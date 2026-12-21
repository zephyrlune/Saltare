from __future__ import annotations

import json
import uuid
from pathlib import Path
from threading import Lock

import cv2
import mediapipe as mp
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from mediapipe.tasks import python
from mediapipe.tasks.python import vision
from pydantic import BaseModel

try:
    from .recorder import RoundRecorder, recording_tag
except ImportError:  # imported as a top-level module, e.g. by backend/extract_pose.py
    from recorder import RoundRecorder, recording_tag

ROOT = Path(__file__).resolve().parent.parent
OUTPUT_DIR = ROOT / "output"
MODEL_PATH = ROOT / "models" / "pose_landmarker_full.task"
MIN_VISIBILITY = 0.5
# same 13 joints, in the same order, as the reference .npz files
JOINT_INDICES = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]

# ---- scoring: every tuning constant lives here ----
# A round is judged in short parts, each aligned on its own (a child's timing drifts), mainly on how the arms MOVE.
# The player may be late, and may use either side: the best delay and the best side count.
MAX_EARLY_SECONDS = 0.2
MAX_DELAY_SECONDS = 2.0
DELAY_STEP_SECONDS = 0.1
# dancing from memory also changes the tempo: the player's clock is tried at these speeds (0.7 = 30% slower)
SPEEDS = (1.0, 0.9, 0.8, 1.1, 0.7)
# a dance is cut into equal parts of about this length; the round score is their frame-weighted mean
PART_SECONDS = 2.5
MIN_PART_FRAMES = 4
FREE_DELAY_SECONDS = 1.2  # no time penalty up to here, then less down to none at MAX_DELAY_SECONDS
# until this much of a round has been seen, a score is shown but not counted
MIN_ROUND_FRAMES = 8
MIN_ROUND_SECONDS = 1.5
# a frame is only comparable with both shoulders and at least this many joints
MIN_COMPARED_JOINTS = 7
# motion: elbows and wrists relative to the shoulders; correlation <= CORRELATION_ZERO earns nothing
MOTION_JOINTS = [3, 4, 5, 6]
CORRELATION_ZERO = 0.15
CORRELATION_FULL = 0.75
# pose: mean joint distance in shoulder widths, 100 up to FREE_DISTANCE, 0 from ZERO_DISTANCE
JOINT_WEIGHTS = np.array([0.5, 0.5, 0.5, 1.5, 1.5, 2.0, 2.0, 0.5, 0.5, 1.0, 1.0, 1.0, 1.0])
FREE_DISTANCE = 0.10
ZERO_DISTANCE = 1.20
# a body turned sideways keeps at least this share of its torso length as its shoulder width
MIN_WIDTH_PER_TORSO = 0.6
# moving much less than the dancer (standing still): <= MOTION_NONE scores nothing, >= MOTION_FULL everything
MOTION_NONE = 0.35
MOTION_FULL = 0.8
MIN_REFERENCE_MOTION = 0.08
WEIGHT_MOTION = 0.6
WEIGHT_POSE = 0.2
WEIGHT_TIME = 0.2
WEIGHT_CLASSIFIER = 0.0  # w3, reserved for a future classifier score
MIRRORED_JOINTS = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11]

app = FastAPI(title="Saltare Pose API")
app.add_middleware(
    CORSMiddleware,
    # any local dev/preview port (Vite moves to 5174, 5175… when 5173 is busy)
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1|\[::1\]):\d+",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

sessions: dict[str, "DanceSession"] = {}
sessions_lock = Lock()


def dance_files() -> list[Path]:
    return sorted(OUTPUT_DIR.glob("*_pose.npz"))


def dance_id(path: Path) -> str:
    return path.stem.removesuffix("_pose")


def load_reference(reference_path: Path) -> tuple[np.ndarray, float]:
    with np.load(reference_path, allow_pickle=False) as data:
        poses = data["keypoints_normalized"].astype(np.float32)
        fps = float(data["fps"]) if "fps" in data else 30.0
    # compare in pixels: x and y normalized by width and height distort the body differently per aspect ratio
    metadata_path = reference_path.with_name(f"{reference_path.stem}_metadata.json")
    metadata = json.loads(metadata_path.read_text(encoding="utf-8")) if metadata_path.exists() else {}
    width, height = metadata.get("frame_width", 0), metadata.get("frame_height", 0)
    if width > 0 and height > 0:
        poses[..., :2] *= (width, height)
    else:
        print(f"WARNING: no valid frame size for {reference_path.name}; its scores are not aspect-correct")
    return poses, fps


def mean_point(poses: np.ndarray, indices: tuple[int, int]) -> np.ndarray:
    """Mean of the visible joints among `indices`, NaN when none is."""
    points = poses[..., indices, :2]
    seen = visible(poses)[..., indices, None]
    with np.errstate(invalid="ignore"):
        return np.where(seen, points, 0.0).sum(axis=-2) / seen.sum(axis=-2)


def visible(poses: np.ndarray) -> np.ndarray:
    return np.isfinite(poses[..., :2]).all(axis=-1) & (poses[..., 2] >= MIN_VISIBILITY)


def is_comparable(poses: np.ndarray) -> np.ndarray:
    seen = visible(poses)
    return seen[..., 1] & seen[..., 2] & (seen.sum(axis=-1) >= MIN_COMPARED_JOINTS)


def body_scale(poses: np.ndarray) -> float:
    """One shoulder width for a whole window, so a single turned frame cannot blow up its distances."""
    shoulders = poses[:, 1, :2] - poses[:, 2, :2]
    width = np.median(np.linalg.norm(shoulders, axis=1))
    torso = np.linalg.norm(mean_point(poses, (1, 2)) - mean_point(poses, (7, 8)), axis=1)
    torso = torso[np.isfinite(torso)]
    if torso.size:
        width = max(width, MIN_WIDTH_PER_TORSO * np.median(torso))
    return max(float(width), 1e-6)


def movement(points: np.ndarray, seen: np.ndarray) -> float:
    """How far the joints travel within a window (weighted standard deviation of their positions)."""
    count = seen.sum(axis=0)
    moving = count >= 2
    if not moving.any():
        return 0.0
    held = np.where(seen[..., None], points, 0.0)
    mean = held.sum(axis=0) / np.maximum(count, 1)[:, None]
    squared = (np.where(seen[..., None], points - mean, 0.0) ** 2).sum(axis=(0, 2))
    return float(np.average(np.sqrt(squared[moving] / count[moving]), weights=JOINT_WEIGHTS[moving]))


def ramp(value: float, zero_at: float, full_at: float) -> float:
    return float(np.clip((value - zero_at) / (full_at - zero_at), 0.0, 1.0))


def motion_likeness(a: np.ndarray, b: np.ndarray, seen: np.ndarray) -> float:
    """Correlation of how two sets of joints move; positions that are merely offset do not matter."""
    mask = seen[..., None]
    count = np.maximum(mask.sum(axis=0), 1)
    a = np.where(mask, a - np.where(mask, a, 0.0).sum(axis=0) / count, 0.0)
    b = np.where(mask, b - np.where(mask, b, 0.0).sum(axis=0) / count, 0.0)
    size = np.sqrt((a * a).sum() * (b * b).sum())
    return float((a * b).sum() / size) if size > 1e-9 else 0.0


def match_round(user: np.ndarray, times: np.ndarray, poses: np.ndarray, fps: float) -> dict[str, float] | None:
    """Score a round so far, at the tempo, delay and side that suit the player best.

    `user` is (frames, 13, 3), oldest first; `times` are its moments in the reference, in seconds.
    """
    seen = visible(user)
    points = (user[..., :2] - mean_point(user, (1, 2))[:, None]) / body_scale(user)
    sides = [(points, seen), (points[:, MIRRORED_JOINTS] * (-1.0, 1.0), seen[:, MIRRORED_JOINTS])]
    best = None
    steps = range(round(-MAX_EARLY_SECONDS / DELAY_STEP_SECONDS), round(MAX_DELAY_SECONDS / DELAY_STEP_SECONDS) + 1)
    for speed, delay in ((speed, step * DELAY_STEP_SECONDS) for speed in SPEEDS for step in steps):
        index = np.rint((times * speed - delay) * fps).astype(int)
        reference = poses[np.clip(index, 0, len(poses) - 1)]
        usable = (index >= 0) & (index < len(poses)) & is_comparable(reference)
        if usable.sum() < max(1, round(0.6 * len(user))):
            continue
        reference = reference[usable]
        target = (reference[..., :2] - mean_point(reference, (1, 2))[:, None]) / body_scale(reference)
        target_seen = visible(reference)
        time_part = 1.0 - ramp(delay, FREE_DELAY_SECONDS, MAX_DELAY_SECONDS)
        for side_points, side_seen in sides:
            own, both = side_points[usable], side_seen[usable] & target_seen
            weights = both * JOINT_WEIGHTS
            if not weights.sum(axis=1).all():
                continue
            gaps = np.where(both, np.linalg.norm(own - target, axis=2), 0.0)
            distance = float(np.mean((gaps * weights).sum(axis=1) / weights.sum(axis=1)))
            likeness = motion_likeness(own[:, MOTION_JOINTS], target[:, MOTION_JOINTS], both[:, MOTION_JOINTS])
            reference_movement = movement(target, both)
            ratio = movement(own, both) / reference_movement if reference_movement >= MIN_REFERENCE_MOTION else 1.0
            motion_part = ramp(likeness, CORRELATION_ZERO, CORRELATION_FULL)
            pose_part = 1.0 - ramp(distance, FREE_DISTANCE, ZERO_DISTANCE)
            classifier = 0.0  # no classifier yet
            quality = (WEIGHT_MOTION * motion_part + WEIGHT_POSE * pose_part + WEIGHT_CLASSIFIER * classifier) / (WEIGHT_MOTION + WEIGHT_POSE + WEIGHT_CLASSIFIER)
            score = 100.0 * quality * (WEIGHT_MOTION + WEIGHT_POSE + WEIGHT_TIME * time_part)
            score *= ramp(ratio, MOTION_NONE, MOTION_FULL)
            if best is None or score > best["score"] + 1e-6:
                best = {"score": score, "likeness": likeness, "distance": distance, "delay": delay, "speed": speed,
                        "motion_ratio": ratio, "mirrored": side_points is not points,
                        "joints": int(both[-1].sum()), "frame_index": int(index[usable][-1])}
    return best


class ScoreBuffer:
    """The camera poses of the running round; each new one updates the round's score."""

    def __init__(self) -> None:
        self.key: object = None
        self.frames: list[tuple[float, np.ndarray]] = []
        self.parts: dict[int, tuple[float, int]] = {}  # part number -> (score, frames)

    def add(self, key: object, time: float, pose: np.ndarray, poses: np.ndarray, fps: float) -> tuple[float, bool, int, int] | None:
        """Returns (round score so far, counts, visible joints, reference frame), or None for an unusable frame.

        `counts` is False while too little of the round has been seen to judge it fairly.
        """
        # a new round, another dance or a clock that went back starts afresh
        if key != self.key or (self.frames and time < self.frames[-1][0]):
            self.key = key
            self.frames.clear()
            self.parts.clear()
        if not is_comparable(pose):
            return None
        self.frames.append((time, pose))
        duration = len(poses) / fps
        count = max(1, round(duration / PART_SECONDS))

        def part_of(moment: float) -> int:
            return min(int(moment * count / duration), count - 1)

        number = part_of(time)
        current = [(moment, frame) for moment, frame in self.frames if part_of(moment) == number]
        match = match_round(np.stack([frame for _, frame in current]), np.array([moment for moment, _ in current]), poses, fps)
        if match is None:
            return None
        if len(current) >= MIN_PART_FRAMES:
            self.parts[number] = (match["score"], len(current))
        # a part that has only just begun does not move the score yet
        judged = list(self.parts.values()) or [(match["score"], len(current))]
        score = sum(value * frames for value, frames in judged) / sum(frames for _, frames in judged)
        counts = len(self.frames) >= MIN_ROUND_FRAMES and time - self.frames[0][0] >= MIN_ROUND_SECONDS
        return score, counts, match["joints"], match["frame_index"]


class DanceSession:
    def __init__(self, reference_paths: dict[str, Path], default_id: str):
        # one reference per dance, because every round may play a different video
        self.references = {name: load_reference(path) for name, path in reference_paths.items()}
        self.default_id = default_id
        self.poses, self.fps = self.references[default_id]
        self.frames_scored = 0
        self.round_scores: list[float | None] = [None, None, None]
        self.frame_count = 0
        self.buffer = ScoreBuffer()
        tag = recording_tag()
        self.recorder = RoundRecorder(tag) if tag else None
        self.landmarker = vision.PoseLandmarker.create_from_options(
            vision.PoseLandmarkerOptions(
                base_options=python.BaseOptions(model_asset_path=str(MODEL_PATH)),
                running_mode=vision.RunningMode.IMAGE,
                num_poses=1,
                min_pose_detection_confidence=0.5,
                min_pose_presence_confidence=0.5,
                min_tracking_confidence=0.5,
            )
        )

    def close(self) -> None:
        self.landmarker.close()

    def extract_pose(self, image_bytes: bytes) -> np.ndarray:
        image = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
        if image is None:
            raise HTTPException(status_code=400, detail="Invalid image frame")
        image_rgb = cv2.cvtColor(cv2.flip(image, 1), cv2.COLOR_BGR2RGB)  # mirror: the player's left hand copies the dancer's screen-left hand
        result = self.landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(image_rgb)))
        pose = np.full((len(JOINT_INDICES), 3), np.nan, dtype=np.float32)
        height, width = image.shape[:2]
        if result.pose_landmarks:
            landmarks = result.pose_landmarks[0]
            for output_index, landmark_index in enumerate(JOINT_INDICES):
                landmark = landmarks[landmark_index]
                if landmark.visibility is not None and landmark.visibility >= MIN_VISIBILITY:
                    pose[output_index] = [landmark.x * width, landmark.y * height, landmark.visibility]
        return pose


class StartSessionRequest(BaseModel):
    dance_id: str
    dance_ids: list[str] = []


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/dances")
def dances() -> list[dict[str, object]]:
    result = []
    for path in dance_files():
        metadata_path = OUTPUT_DIR / f"{path.stem}_metadata.json"
        metadata = json.loads(metadata_path.read_text(encoding="utf-8")) if metadata_path.exists() else {}
        result.append({"id": dance_id(path), "label": metadata.get("source_video", dance_id(path)), "frames": metadata.get("num_frames")})
    return result


@app.post("/api/sessions")
def start_session(request: StartSessionRequest) -> dict[str, object]:
    available = {dance_id(path): path for path in dance_files()}
    wanted = [request.dance_id, *request.dance_ids]
    for name in wanted:
        if name not in available:
            raise HTTPException(status_code=404, detail=f"Unknown dance: {name}")
    session_id = uuid.uuid4().hex
    with sessions_lock:
        sessions[session_id] = DanceSession({name: available[name] for name in wanted}, request.dance_id)
    session = sessions[session_id]
    return {"session_id": session_id, "reference_id": request.dance_id, "fps": session.fps, "frames": len(session.poses)}


@app.post("/api/sessions/{session_id}/frames")
def score_frame(
    session_id: str,
    frame: UploadFile = File(...),
    round_number: int = Form(1),
    reference_ms: float | None = Form(None),
    dance_id: str | None = Form(None),
) -> dict[str, object]:
    session = sessions.get(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Unknown or expired session")
    reference = session.references.get(dance_id or session.default_id)
    if reference is None:
        raise HTTPException(status_code=404, detail=f"Dance not in this session: {dance_id}")
    poses, fps = reference
    pose = session.extract_pose(frame.file.read())
    if reference_ms is not None:
        # the camera frame belongs to this moment of the reference video
        time = max(reference_ms / 1000.0, 0.0)
    else:
        time = (session.frame_count % len(poses)) / fps
    round_index = min(max(round_number - 1, 0), 2)
    if session.recorder is not None:
        session.recorder.add(round_index, dance_id or session.default_id, time, pose)
    result = session.buffer.add((round_index, dance_id or session.default_id), time, pose, poses, fps)
    session.frame_count += 1
    if result is None:
        score, counts, visible_joints = 0.0, False, 0
        reference_index = int(np.clip(round(time * fps), 0, len(poses) - 1))
    else:
        score, counts, visible_joints, reference_index = result
    if counts:
        session.frames_scored += 1
        session.round_scores[round_index] = score  # the latest covers the whole round
    finished = [value for value in session.round_scores if value is not None]
    # before the first counted frame, show the provisional score
    average = float(np.mean(finished)) if finished else score
    return {"score": round(score), "average_score": round(average), "frame_index": reference_index, "round": round_index + 1, "visible_joints": visible_joints, "detected": bool(visible_joints)}


@app.post("/api/sessions/{session_id}/finish")
def finish_session(session_id: str) -> dict[str, object]:
    with sessions_lock:
        session = sessions.pop(session_id, None)
    if session is None:
        raise HTTPException(status_code=404, detail="Unknown or expired session")
    finished = [value for value in session.round_scores if value is not None]
    average = float(np.mean(finished)) if finished else 0.0
    round_scores = [0 if value is None else round(value) for value in session.round_scores]
    if session.recorder is not None:
        for path in session.recorder.save(session.round_scores):
            print(f"recorded {path.relative_to(ROOT)}")
    session.close()
    return {"score": round(average), "round_scores": round_scores, "frames_scored": session.frames_scored}

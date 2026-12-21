"""Loads skeleton clips, puts them on one clock and one body scale, and cuts them into windows.

Two kinds of clips are read:
  * recordings of players, made by the game (data/recordings/<session>/*.npz, see backend/recorder.py)
  * the reference dances themselves (output/IMG_*_pose.npz), danced by someone who is not in the recordings

Every clip is resampled to FPS frames per second, then cut into windows of WINDOW_SECONDS. A window is
(WINDOW_FRAMES, 13, 3): x and y relative to the shoulders in shoulder widths, and a 0/1 "joint seen" flag.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RECORDINGS_DIR = ROOT / "data" / "recordings"
REFERENCE_DIR = ROOT / "output"
# the dances the game plays; the order fixes the class numbers
DANCES = ["IMG_5205", "IMG_5207", "IMG_5208", "IMG_5209", "IMG_5213", "IMG_5214", "IMG_5215", "IMG_5216", "IMG_5217"]
JOINT_NAMES = ["nose", "left_shoulder", "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist",
               "left_hip", "right_hip", "left_knee", "right_knee", "left_ankle", "right_ankle"]
MIRRORED_JOINTS = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11]
MIN_VISIBILITY = 0.5
FPS = 10
WINDOW_SECONDS = 2.5  # the same length as one scoring part in backend/main.py
WINDOW_FRAMES = round(WINDOW_SECONDS * FPS)
MAX_GAP_SECONDS = 0.5  # a joint missing for longer than this stays missing instead of being interpolated
MIN_WIDTH_PER_TORSO = 0.6


@dataclass
class Clip:
    poses: np.ndarray  # (frames, 13, 3) at FPS: x, y in pixels, seen flag
    label: int
    session: str  # who/when: the recording folder, or "reference"
    name: str


def resample(keypoints: np.ndarray, times: np.ndarray) -> np.ndarray:
    """Linear interpolation of every joint onto a regular FPS clock; long gaps stay unseen."""
    order = np.argsort(times)
    keypoints, times = keypoints[order], times[order]
    grid = np.arange(times[0], times[-1] + 1e-6, 1.0 / FPS)
    out = np.zeros((len(grid), keypoints.shape[1], 3), dtype=np.float32)
    seen = np.isfinite(keypoints[..., :2]).all(axis=-1) & (np.nan_to_num(keypoints[..., 2]) >= MIN_VISIBILITY)
    for joint in range(keypoints.shape[1]):
        known = seen[:, joint]
        if known.sum() < 2:
            continue
        t = times[known]
        for axis in (0, 1):
            out[:, joint, axis] = np.interp(grid, t, keypoints[known, joint, axis])
        # distance from each grid moment to the nearest real observation of this joint
        nearest = np.abs(grid[:, None] - t[None, :]).min(axis=1)
        out[:, joint, 2] = ((nearest <= MAX_GAP_SECONDS) & (grid >= t[0] - 1e-6) & (grid <= t[-1] + 1e-6)).astype(np.float32)
    return out


def load_recording(path: Path) -> Clip | None:
    with np.load(path, allow_pickle=False) as data:
        dance = str(data["dance_id"])
        keypoints, times = data["keypoints"], data["times"]
    if dance not in DANCES or len(times) < 2:
        return None
    return Clip(resample(keypoints, times), DANCES.index(dance), path.parent.name, path.stem)


def load_reference(dance: str) -> Clip:
    path = REFERENCE_DIR / f"{dance}_pose.npz"
    with np.load(path, allow_pickle=False) as data:
        keypoints = data["keypoints_normalized"].astype(np.float32)
        fps = float(data["fps"]) if "fps" in data else 30.0
    metadata = json.loads((REFERENCE_DIR / f"{dance}_pose_metadata.json").read_text(encoding="utf-8"))
    keypoints[..., :2] *= (metadata["frame_width"], metadata["frame_height"])  # pixels, like the recordings
    times = np.arange(len(keypoints), dtype=np.float32) / fps
    return Clip(resample(keypoints, times), DANCES.index(dance), "reference", dance)


def load_recordings(folder: Path = RECORDINGS_DIR) -> list[Clip]:
    clips = [load_recording(path) for path in sorted(folder.glob("*/*.npz"))]
    return [clip for clip in clips if clip is not None]


def load_references() -> list[Clip]:
    return [load_reference(dance) for dance in DANCES]


def normalize(window: np.ndarray) -> np.ndarray:
    """Shoulder midpoint at the origin, one shoulder width as the unit; unseen joints become 0."""
    seen = window[..., 2] > 0
    xy = window[..., :2].copy()
    both = seen[:, 1] & seen[:, 2]
    if both.any():
        center = (xy[:, 1] + xy[:, 2]) / 2
        # frames without both shoulders borrow the nearest frame that has them
        idx = np.where(both)[0]
        nearest = idx[np.abs(np.arange(len(window))[:, None] - idx[None, :]).argmin(axis=1)]
        center = center[nearest]
        width = np.median(np.linalg.norm(xy[both, 1] - xy[both, 2], axis=1))
        hips = seen[:, 7] & seen[:, 8] & both
        if hips.any():
            torso = np.linalg.norm((xy[hips, 1] + xy[hips, 2]) / 2 - (xy[hips, 7] + xy[hips, 8]) / 2, axis=1)
            width = max(width, MIN_WIDTH_PER_TORSO * np.median(torso))
    else:
        center = np.zeros((len(window), 2), dtype=np.float32)
        width = 1.0
    xy = (xy - center[:, None]) / max(float(width), 1e-6)
    xy[~seen] = 0.0
    return np.concatenate([xy, seen[..., None].astype(np.float32)], axis=-1).astype(np.float32)


def windows(clip: Clip, stride: int = 5) -> np.ndarray:
    """(n, WINDOW_FRAMES, 13, 3) normalized windows; a clip shorter than a window is padded with its last frame."""
    poses = clip.poses
    if len(poses) < WINDOW_FRAMES:
        poses = np.concatenate([poses, np.repeat(poses[-1:], WINDOW_FRAMES - len(poses), axis=0)])
    starts = range(0, len(poses) - WINDOW_FRAMES + 1, stride)
    return np.stack([normalize(poses[s:s + WINDOW_FRAMES]) for s in starts])


def to_arrays(clips: list[Clip], stride: int = 5) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Windows, their labels, and the index of the clip each window came from."""
    xs, ys, owners = [], [], []
    for index, clip in enumerate(clips):
        w = windows(clip, stride)
        xs.append(w)
        ys.append(np.full(len(w), clip.label))
        owners.append(np.full(len(w), index))
    return np.concatenate(xs), np.concatenate(ys), np.concatenate(owners)


def split_by_session(clips: list[Clip], test_sessions: list[str], val_share: float = 0.2, seed: int = 0):
    """Test = whole sessions never seen in training; validation = a share of the other clips, per dance."""
    test = [c for c in clips if c.session in test_sessions]
    rest = [c for c in clips if c.session not in test_sessions]
    rng = np.random.default_rng(seed)
    train, val = [], []
    for label in range(len(DANCES)):
        group = [c for c in rest if c.label == label]
        rng.shuffle(group)
        cut = int(round(len(group) * val_share)) if len(group) > 1 else 0
        val += group[:cut]
        train += group[cut:]
    return train, val, test


def summary(clips: list[Clip]) -> str:
    """Clips per dance and session, to check the data is balanced before training."""
    sessions = sorted({c.session for c in clips})
    lines = ["dance      " + "  ".join(f"{s:>10}" for s in sessions) + "      total"]
    for label, dance in enumerate(DANCES):
        counts = [sum(1 for c in clips if c.label == label and c.session == s) for s in sessions]
        lines.append(f"{dance:<10} " + "  ".join(f"{n:>10}" for n in counts) + f"  {sum(counts):>9}")
    return "\n".join(lines)


# ---- augmentation, applied to normalized windows during training only ----

def augment(batch: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    out = batch.copy()
    n = len(out)
    # mirror: the game accepts either side, so a mirrored move is the same move
    flip = rng.random(n) < 0.5
    out[flip] = out[flip][:, :, MIRRORED_JOINTS]
    out[flip, :, :, 0] *= -1
    # small rotation and size change of the whole body
    angle = rng.uniform(-0.17, 0.17, n)  # about +-10 degrees
    scale = rng.uniform(0.9, 1.1, n)
    cos, sin = np.cos(angle) * scale, np.sin(angle) * scale
    x, y = out[..., 0].copy(), out[..., 1].copy()
    out[..., 0] = cos[:, None, None] * x - sin[:, None, None] * y
    out[..., 1] = sin[:, None, None] * x + cos[:, None, None] * y
    # tempo: the same move a bit faster or slower
    for i in range(n):
        speed = rng.uniform(0.8, 1.2)
        source = np.clip(np.arange(WINDOW_FRAMES) * speed, 0, WINDOW_FRAMES - 1)
        low = np.floor(source).astype(int)
        high = np.minimum(low + 1, WINDOW_FRAMES - 1)
        part = (source - low)[:, None, None]
        out[i] = out[i, low] * (1 - part) + out[i, high] * part
        out[i, :, :, 2] = np.minimum(batch[i, low, :, 2], batch[i, high, :, 2])
    # keypoint jitter, and now and then a joint the camera lost
    out[..., :2] += rng.normal(0, 0.03, out[..., :2].shape)
    lost = rng.random((n, 1, out.shape[2])) < 0.05
    lost = np.broadcast_to(lost, out.shape[:3])
    out[..., :2][lost] = 0.0
    out[..., 2][lost] = 0.0
    seen = out[..., 2:3] > 0
    out[..., :2] *= seen
    return out.astype(np.float32)

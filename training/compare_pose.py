"""Compares the pose estimators on the same video: MediaPipe Pose Lite, MediaPipe Pose Full and YOLO26n-pose.

    python -m training.compare_pose path/to/video.mp4 [more videos...]

There are no hand-labelled joints, so this measures what can be measured without them:
  * speed: milliseconds per frame on this computer (the game needs real time)
  * detection: share of frames with a person, and joints seen per frame (of 13, confidence >= 0.5)
  * stability: jitter, the frame-to-frame acceleration of the joints in shoulder widths (lower = steadier)
  * size: model file size, and parameters where the framework reports them
  * agreement: how far apart two models put the same joint (in shoulder widths), and the share within 0.2
Writes experiments/pose-compare-<time>/: results.md, results.json, pose_compare.png.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT / "models"
EXPERIMENTS_DIR = ROOT / "experiments"
MIN_CONFIDENCE = 0.5
WARMUP_FRAMES = 5
JOINT_NAMES = ["nose", "left_shoulder", "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist",
               "left_hip", "right_hip", "left_knee", "right_knee", "left_ankle", "right_ankle"]
MEDIAPIPE_JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
COCO_JOINTS = [0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]  # YOLO pose uses the 17 COCO keypoints


class MediaPipeEstimator:
    def __init__(self, name: str, model_file: str):
        import mediapipe as mp
        from mediapipe.tasks import python
        from mediapipe.tasks.python import vision

        self.mp = mp
        self.name = name
        self.path = MODELS_DIR / model_file
        self.landmarker = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(
            base_options=python.BaseOptions(model_asset_path=str(self.path)),
            running_mode=vision.RunningMode.VIDEO, num_poses=1,
            min_pose_detection_confidence=0.5, min_pose_presence_confidence=0.5, min_tracking_confidence=0.5,
        ))
        self.parameters = None  # a .task bundle does not report its parameter count

    def __call__(self, frame_bgr: np.ndarray, timestamp_ms: int) -> np.ndarray:
        height, width = frame_bgr.shape[:2]
        image = self.mp.Image(image_format=self.mp.ImageFormat.SRGB, data=np.ascontiguousarray(cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)))
        result = self.landmarker.detect_for_video(image, timestamp_ms)
        pose = np.full((13, 3), np.nan, dtype=np.float32)
        if result.pose_landmarks:
            for j, index in enumerate(MEDIAPIPE_JOINTS):
                lm = result.pose_landmarks[0][index]
                pose[j] = [lm.x * width, lm.y * height, lm.visibility if lm.visibility is not None else 0.0]
        return pose

    def close(self) -> None:
        self.landmarker.close()


class YoloEstimator:
    def __init__(self, name: str, model_file: str):
        from ultralytics import YOLO

        self.name = name
        self.path = MODELS_DIR / model_file
        self.model = YOLO(str(self.path))
        self.parameters = int(sum(p.numel() for p in self.model.model.parameters()))

    def __call__(self, frame_bgr: np.ndarray, timestamp_ms: int) -> np.ndarray:
        result = self.model(frame_bgr, verbose=False)[0]
        pose = np.full((13, 3), np.nan, dtype=np.float32)
        if result.keypoints is None or len(result.keypoints) == 0:
            return pose
        # the most confident person, like num_poses=1 for MediaPipe
        best = int(result.boxes.conf.argmax()) if result.boxes is not None and len(result.boxes) else 0
        xy = result.keypoints.xy[best].cpu().numpy()
        conf = result.keypoints.conf[best].cpu().numpy() if result.keypoints.conf is not None else np.ones(len(xy))
        pose[:, :2] = xy[COCO_JOINTS]
        pose[:, 2] = conf[COCO_JOINTS]
        return pose

    def close(self) -> None:
        pass


ESTIMATORS = [
    ("MediaPipe Lite", lambda: MediaPipeEstimator("MediaPipe Lite", "pose_landmarker_lite.task")),
    ("MediaPipe Full", lambda: MediaPipeEstimator("MediaPipe Full", "pose_landmarker_full.task")),
    ("YOLO26n-pose", lambda: YoloEstimator("YOLO26n-pose", "yolo26n-pose.pt")),
]


def run_video(estimator, video: Path) -> tuple[np.ndarray, list[float]]:
    cap = cv2.VideoCapture(str(video))
    if not cap.isOpened():
        raise SystemExit(f"Could not open video: {video}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    poses, times = [], []
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        start = time.perf_counter()
        poses.append(estimator(frame, round(len(poses) * 1000 / fps)))
        times.append((time.perf_counter() - start) * 1000)
    cap.release()
    return np.stack(poses), times[WARMUP_FRAMES:]


def seen(poses: np.ndarray) -> np.ndarray:
    return np.isfinite(poses[..., 0]) & (np.nan_to_num(poses[..., 2]) >= MIN_CONFIDENCE)


def shoulder_width(poses: np.ndarray) -> np.ndarray:
    width = np.linalg.norm(poses[:, 1, :2] - poses[:, 2, :2], axis=1)
    return np.where(seen(poses)[:, 1] & seen(poses)[:, 2], width, np.nan)


def jitter(poses: np.ndarray) -> float:
    ok = seen(poses)
    width = np.nanmedian(shoulder_width(poses))
    if not np.isfinite(width) or width <= 0:
        return float("nan")
    both = ok[2:] & ok[1:-1] & ok[:-2]
    accel = np.linalg.norm(poses[2:, :, :2] - 2 * poses[1:-1, :, :2] + poses[:-2, :, :2], axis=2) / width
    return float(accel[both].mean()) if both.any() else float("nan")


def agreement(a: np.ndarray, b: np.ndarray) -> dict:
    n = min(len(a), len(b))
    a, b = a[:n], b[:n]
    both = seen(a) & seen(b)
    width = np.nanmedian(shoulder_width(a))
    distance = np.linalg.norm(a[..., :2] - b[..., :2], axis=2) / width
    values = distance[both]
    return {"mean_distance_shoulder_widths": float(values.mean()) if values.size else float("nan"),
            "share_within_0.2": float((values <= 0.2).mean()) if values.size else float("nan"),
            "joints_compared": int(values.size)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("videos", nargs="+", type=Path)
    args = parser.parse_args()
    out_dir = EXPERIMENTS_DIR / time.strftime("pose-compare-%Y%m%d-%H%M%S")
    out_dir.mkdir(parents=True, exist_ok=True)

    poses_by_model: dict[str, list[np.ndarray]] = {}
    results = {}
    for name, make in ESTIMATORS:
        print(f"== {name} ==")
        estimator = make()  # a fresh MediaPipe instance per model; its VIDEO clock is per instance
        all_poses, all_times = [], []
        for video in args.videos:
            if isinstance(estimator, MediaPipeEstimator):
                estimator.close()
                estimator = make()  # the VIDEO clock must restart for each video
            poses, times = run_video(estimator, video)
            all_poses.append(poses)
            all_times += times
            print(f"  {video.name}: {len(poses)} frames")
        estimator.close()
        poses_by_model[name] = all_poses
        stacked = np.concatenate(all_poses)
        ok = seen(stacked)
        detected = ok.any(axis=1)
        results[name] = {
            "frames": int(len(stacked)),
            "ms_per_frame_mean": float(np.mean(all_times)), "ms_per_frame_median": float(np.median(all_times)),
            "fps": float(1000 / np.mean(all_times)),
            "detection_rate": float(detected.mean()),
            "joints_seen_per_frame": float(ok.sum(axis=1)[detected].mean()) if detected.any() else 0.0,
            "per_joint_seen_rate": {j: float(ok[:, i].mean()) for i, j in enumerate(JOINT_NAMES)},
            "mean_confidence_seen": float(np.nanmean(stacked[..., 2][ok])) if ok.any() else float("nan"),
            "jitter": float(np.nanmean([jitter(p) for p in all_poses])),
            "model_file_mb": estimator.path.stat().st_size / 1e6,
            "parameters": estimator.parameters,
        }
        print({k: round(v, 3) if isinstance(v, float) else v for k, v in results[name].items() if k != "per_joint_seen_rate"})

    names = [name for name, _ in ESTIMATORS]
    pairs = {}
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            pairs[f"{a} vs {b}"] = agreement(np.concatenate(poses_by_model[a]), np.concatenate(poses_by_model[b]))

    (out_dir / "results.json").write_text(json.dumps({"videos": [str(v) for v in args.videos], "results": results, "agreement": pairs}, indent=2), encoding="utf-8")
    lines = ["| Model | ms/frame (mean) | FPS | Detection rate | Joints seen /13 | Mean confidence | Jitter (lower = steadier) | File MB | Parameters |",
             "|---|---|---|---|---|---|---|---|---|"]
    for name, r in results.items():
        params = f"{r['parameters']:,}" if r["parameters"] else "n/a"
        lines.append(f"| {name} | {r['ms_per_frame_mean']:.1f} | {r['fps']:.1f} | {r['detection_rate']:.1%} | {r['joints_seen_per_frame']:.1f} | "
                     f"{r['mean_confidence_seen']:.3f} | {r['jitter']:.4f} | {r['model_file_mb']:.1f} | {params} |")
    lines += ["", "| Pair | Mean distance (shoulder widths) | Share within 0.2 | Joints compared |", "|---|---|---|---|"]
    for pair, a in pairs.items():
        lines.append(f"| {pair} | {a['mean_distance_shoulder_widths']:.3f} | {a['share_within_0.2']:.1%} | {a['joints_compared']} |")
    (out_dir / "results.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    plot(results, out_dir / "pose_compare.png")
    print("\n" + "\n".join(lines) + f"\n\nwrote {out_dir}")


def plot(results: dict, path: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    names = list(results)
    fig, axes = plt.subplots(1, 4, figsize=(15, 3.6))
    panels = [("ms_per_frame_mean", "ms per frame (lower = faster)"), ("detection_rate", "detection rate"),
              ("joints_seen_per_frame", "joints seen per frame (of 13)"), ("jitter", "jitter (lower = steadier)")]
    for ax, (key, title) in zip(axes, panels):
        values = [results[n][key] for n in names]
        ax.bar(names, values, color=["#7aa6c2", "#2f6f95", "#d98c4a"])
        ax.set_title(title, fontsize=10)
        ax.tick_params(axis="x", labelsize=8, rotation=15)
        for i, v in enumerate(values):
            ax.text(i, v, f"{v:.2f}" if v < 10 else f"{v:.0f}", ha="center", va="bottom", fontsize=8)
    fig.tight_layout()
    fig.savefig(path, dpi=130)
    plt.close(fig)


if __name__ == "__main__":
    main()

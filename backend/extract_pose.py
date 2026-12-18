"""Extract the reference skeleton of a dance video into output/<id>_pose.npz.

Usage (from the repository root):
    python backend/extract_pose.py frontend/public/reference-dance.mp4

The id defaults to the video's file name; pass --id to choose another one.
The settings match notebooks/01_experiment.ipynb.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python
from mediapipe.tasks.python import vision

from main import JOINT_INDICES, MIN_VISIBILITY, MODEL_PATH, OUTPUT_DIR

JOINT_NAMES = [
    "nose",
    "left_shoulder", "right_shoulder",
    "left_elbow", "right_elbow",
    "left_wrist", "right_wrist",
    "left_hip", "right_hip",
    "left_knee", "right_knee",
    "left_ankle", "right_ankle",
]


def extract(video_path: Path, dance_id: str) -> None:
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise SystemExit(f"Could not open video: {video_path}")
    fps = cap.get(cv2.CAP_PROP_FPS)
    if fps <= 0:
        cap.release()
        raise SystemExit("Invalid video frame rate.")

    options = vision.PoseLandmarkerOptions(
        base_options=python.BaseOptions(model_asset_path=str(MODEL_PATH)),
        running_mode=vision.RunningMode.VIDEO,
        num_poses=1,
        min_pose_detection_confidence=0.5,
        min_pose_presence_confidence=0.5,
        min_tracking_confidence=0.5,
    )
    skeletons, timestamps_ms = [], []
    width = height = 0

    try:
        with vision.PoseLandmarker.create_from_options(options) as landmarker:
            while True:
                success, frame_bgr = cap.read()
                if not success:
                    break
                height, width = frame_bgr.shape[:2]
                frame_rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
                image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(frame_rgb))
                timestamp_ms = round(len(skeletons) * 1000 / fps)
                result = landmarker.detect_for_video(image, timestamp_ms)

                pose = np.full((len(JOINT_INDICES), 3), np.nan, dtype=np.float32)
                if result.pose_landmarks:
                    for j, landmark_index in enumerate(JOINT_INDICES):
                        landmark = result.pose_landmarks[0][landmark_index]
                        if (
                            landmark.visibility is not None
                            and landmark.visibility >= MIN_VISIBILITY
                            and 0 <= landmark.x <= 1
                            and 0 <= landmark.y <= 1
                        ):
                            pose[j] = [landmark.x, landmark.y, landmark.visibility]
                skeletons.append(pose)
                timestamps_ms.append(timestamp_ms)
    finally:
        cap.release()

    if not skeletons:
        raise SystemExit("No frames were processed from the input video.")

    keypoints = np.asarray(skeletons, dtype=np.float32)
    keypoints_px = keypoints.copy()
    keypoints_px[:, :, 0] *= width
    keypoints_px[:, :, 1] *= height

    OUTPUT_DIR.mkdir(exist_ok=True)
    pose_path = OUTPUT_DIR / f"{dance_id}_pose.npz"
    np.savez_compressed(
        pose_path,
        keypoints_normalized=keypoints,
        keypoints_px=keypoints_px,
        timestamps_ms=np.asarray(timestamps_ms, dtype=np.int64),
        fps=np.float32(fps),
        joint_names=np.asarray(JOINT_NAMES),
    )
    metadata = {
        "source_video": video_path.name,
        "num_frames": len(keypoints),
        "fps": float(fps),
        "frame_width": width,
        "frame_height": height,
        "num_joints": len(JOINT_NAMES),
        "joint_names": JOINT_NAMES,
    }
    (OUTPUT_DIR / f"{dance_id}_pose_metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    detected = int(np.isfinite(keypoints[:, :, 0]).any(axis=1).sum())
    print(f"Saved {pose_path}: {len(keypoints)} frames at {fps:.2f} fps, pose found in {detected}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Extract a reference pose file from a dance video.")
    parser.add_argument("video", type=Path)
    parser.add_argument("--id", help="dance id (default: the video's file name)")
    args = parser.parse_args()
    extract(args.video, args.id or args.video.stem)

"""Keeps the player's skeleton of every round, to collect training data for the move classifier.

Only keypoints are stored (13 joints: x, y in pixels of the mirrored camera image, and visibility),
never camera images. Recording is off unless SALTARE_RECORD_AS names who is playing, e.g.

    SALTARE_RECORD_AS=van_s1 uvicorn backend.main:app --reload

Each round becomes data/recordings/<SALTARE_RECORD_AS>/<time>_<dance>_r<round>.npz with
    keypoints   (frames, 13, 3) float32
    times       (frames,) float32, seconds into the reference dance
    dance_id    the dance that was played (the class label)
    score       the round score the game gave
"""

from __future__ import annotations

import os
import re
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RECORDINGS_DIR = ROOT / "data" / "recordings"
MIN_SAVED_FRAMES = 5


def recording_tag() -> str | None:
    tag = os.environ.get("SALTARE_RECORD_AS", "").strip()
    if not tag:
        return None
    # the tag becomes a folder name
    return re.sub(r"[^A-Za-z0-9_-]", "_", tag)


class RoundRecorder:
    def __init__(self, tag: str) -> None:
        self.tag = tag
        self.rounds: dict[tuple[int, str], list[tuple[float, np.ndarray]]] = {}

    def add(self, round_index: int, dance_id: str, moment: float, pose: np.ndarray) -> None:
        self.rounds.setdefault((round_index, dance_id), []).append((moment, pose.copy()))

    def save(self, round_scores: list[float | None]) -> list[Path]:
        folder = RECORDINGS_DIR / self.tag
        folder.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime("%Y%m%d-%H%M%S")
        saved = []
        for (round_index, dance_id), frames in sorted(self.rounds.items()):
            # a frame without any visible joint carries nothing to learn from
            frames = [(moment, pose) for moment, pose in frames if np.isfinite(pose[:, 0]).any()]
            if len(frames) < MIN_SAVED_FRAMES:
                continue
            score = round_scores[round_index] if round_index < len(round_scores) else None
            path = folder / f"{stamp}_{dance_id}_r{round_index + 1}.npz"
            np.savez_compressed(
                path,
                keypoints=np.stack([pose for _, pose in frames]).astype(np.float32),
                times=np.array([moment for moment, _ in frames], dtype=np.float32),
                dance_id=np.array(dance_id),
                subject=np.array(self.tag),
                score=np.array(np.nan if score is None else score, dtype=np.float32),
            )
            saved.append(path)
        self.rounds.clear()
        return saved

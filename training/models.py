"""Move classifiers. Input: (batch, frames, 13 joints, 3) windows from training/data.py. Output: one logit per dance."""

from __future__ import annotations

import torch
from torch import nn

FEATURES = 13 * 3


class MLP(nn.Module):
    """Baseline: the whole window flattened, no notion of time order."""

    def __init__(self, frames: int, classes: int, hidden: int = 128, dropout: float = 0.3):
        super().__init__()
        self.net = nn.Sequential(
            nn.Flatten(),
            nn.Linear(frames * FEATURES, hidden), nn.ReLU(), nn.Dropout(dropout),
            nn.Linear(hidden, hidden // 2), nn.ReLU(), nn.Dropout(dropout),
            nn.Linear(hidden // 2, classes),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x)


class GRUClassifier(nn.Module):
    """Reads the window frame by frame; mean and last hidden states feed the classifier."""

    def __init__(self, frames: int, classes: int, hidden: int = 64, dropout: float = 0.3):
        super().__init__()
        self.gru = nn.GRU(FEATURES, hidden, batch_first=True, bidirectional=True)
        self.head = nn.Sequential(nn.Dropout(dropout), nn.Linear(4 * hidden, classes))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        out, _ = self.gru(x.flatten(2))
        return self.head(torch.cat([out.mean(dim=1), out[:, -1]], dim=1))


class CNN1D(nn.Module):
    """Temporal convolutions over the frames, then global average pooling."""

    def __init__(self, frames: int, classes: int, channels: int = 64, dropout: float = 0.3):
        super().__init__()
        self.net = nn.Sequential(
            nn.Conv1d(FEATURES, channels, kernel_size=5, padding=2), nn.BatchNorm1d(channels), nn.ReLU(),
            nn.Conv1d(channels, channels, kernel_size=5, padding=2), nn.BatchNorm1d(channels), nn.ReLU(),
            nn.AdaptiveAvgPool1d(1), nn.Flatten(), nn.Dropout(dropout),
            nn.Linear(channels, classes),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x.flatten(2).transpose(1, 2))


ARCHITECTURES = {"mlp": MLP, "gru": GRUClassifier, "cnn": CNN1D}


def build(name: str, frames: int, classes: int) -> nn.Module:
    return ARCHITECTURES[name](frames, classes)

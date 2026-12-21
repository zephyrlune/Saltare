"""Trains and compares move classifiers on recorded skeletons.

    python -m training.train --summary                      # how many clips per dance and session
    python -m training.train --test-sessions van_s3         # run every experiment
    python -m training.train --cv                           # few clips: leave-one-session-out instead

Every run writes experiments/<time>/: results.json, a results table (results.md), training curves,
confusion matrices, and the weights of each experiment's best epoch.
"""

from __future__ import annotations

import argparse
import json
import time
from dataclasses import asdict, dataclass
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import torch
from torch import nn

from . import data
from .models import build

ROOT = Path(__file__).resolve().parent.parent
EXPERIMENTS_DIR = ROOT / "experiments"


@dataclass
class Experiment:
    name: str
    model: str
    augment: bool
    lr: float = 1e-3
    batch_size: int = 32
    max_epochs: int = 100
    patience: int = 15  # stop when validation loss has not improved for this many epochs


# baseline first; each scenario changes one thing against the one before it
EXPERIMENTS = [
    Experiment("baseline_mlp", "mlp", augment=False),
    Experiment("E1_gru", "gru", augment=False),
    Experiment("E2_gru_augment", "gru", augment=True),
    Experiment("E3_cnn_augment", "cnn", augment=True),
    Experiment("E4_gru_augment_lr1e-4", "gru", augment=True, lr=1e-4),
]


def metrics(true: np.ndarray, pred: np.ndarray, classes: int) -> dict:
    confusion = np.zeros((classes, classes), dtype=int)
    np.add.at(confusion, (true, pred), 1)
    tp = np.diag(confusion).astype(float)
    precision = np.divide(tp, confusion.sum(0), out=np.zeros(classes), where=confusion.sum(0) > 0)
    recall = np.divide(tp, confusion.sum(1), out=np.zeros(classes), where=confusion.sum(1) > 0)
    f1 = np.divide(2 * precision * recall, precision + recall, out=np.zeros(classes), where=(precision + recall) > 0)
    present = confusion.sum(1) > 0  # macro average over the dances that occur in this set
    return {
        "accuracy": float(tp.sum() / max(confusion.sum(), 1)),
        "macro_f1": float(f1[present].mean()) if present.any() else 0.0,
        "per_class_f1": f1.tolist(),
        "confusion": confusion.tolist(),
        "count": int(confusion.sum()),
    }


def predict(model: nn.Module, x: np.ndarray) -> np.ndarray:
    model.eval()
    with torch.no_grad():
        return torch.softmax(model(torch.from_numpy(x)), dim=1).numpy()


def evaluate(model: nn.Module, clips: list[data.Clip]) -> dict:
    """Per window, and per clip (the mean probability of its windows), as the game would judge a round."""
    if not clips:
        return {}
    x, y, owner = data.to_arrays(clips)
    probs = predict(model, x)
    classes = len(data.DANCES)
    clip_probs = np.stack([probs[owner == i].mean(0) for i in range(len(clips))])
    clip_true = np.array([c.label for c in clips])
    clip_pred = clip_probs.argmax(1)
    return {
        "window": metrics(y, probs.argmax(1), classes),
        "clip": metrics(clip_true, clip_pred, classes),
        "clip_errors": [
            {"clip": f"{c.session}/{c.name}", "true": data.DANCES[c.label], "predicted": data.DANCES[p], "confidence": float(clip_probs[i, p])}
            for i, (c, p) in enumerate(zip(clips, clip_pred)) if p != c.label
        ],
    }


def train_one(exp: Experiment, train: list[data.Clip], val: list[data.Clip], seed: int = 0, early_stop: bool = True):
    """With early_stop, the weights of the best validation epoch are kept; without, the last epoch's
    (then the validation clips only draw the curves and choose nothing)."""
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    x_train, y_train, _ = data.to_arrays(train)
    x_val, y_val, _ = data.to_arrays(val) if val else (None, None, None)
    model = build(exp.model, data.WINDOW_FRAMES, len(data.DANCES))
    optimizer = torch.optim.Adam(model.parameters(), lr=exp.lr)
    loss_fn = nn.CrossEntropyLoss()
    history = {"train_loss": [], "val_loss": [], "train_acc": [], "val_acc": []}
    best, best_loss, waited = None, float("inf"), 0
    started = time.perf_counter()
    for epoch in range(exp.max_epochs):
        model.train()
        order = rng.permutation(len(x_train))
        total, correct, seen = 0.0, 0, 0
        for start in range(0, len(order), exp.batch_size):
            idx = order[start:start + exp.batch_size]
            batch = data.augment(x_train[idx], rng) if exp.augment else x_train[idx]
            xb, yb = torch.from_numpy(batch), torch.from_numpy(y_train[idx]).long()
            optimizer.zero_grad()
            logits = model(xb)
            loss = loss_fn(logits, yb)
            loss.backward()
            optimizer.step()
            total += loss.item() * len(idx)
            correct += (logits.argmax(1) == yb).sum().item()
            seen += len(idx)
        history["train_loss"].append(total / seen)
        history["train_acc"].append(correct / seen)
        if x_val is not None:
            model.eval()
            with torch.no_grad():
                logits = model(torch.from_numpy(x_val))
                val_loss = loss_fn(logits, torch.from_numpy(y_val).long()).item()
                val_acc = (logits.argmax(1).numpy() == y_val).mean()
        else:  # no validation clips: fall back to the training loss
            val_loss, val_acc = history["train_loss"][-1], history["train_acc"][-1]
        history["val_loss"].append(float(val_loss))
        history["val_acc"].append(float(val_acc))
        if not early_stop:
            best_epoch = epoch + 1
            continue
        if val_loss < best_loss - 1e-4:
            best_loss, waited = val_loss, 0
            best = {k: v.clone() for k, v in model.state_dict().items()}
            best_epoch = epoch + 1
        else:
            waited += 1
            if waited >= exp.patience:
                break
    if early_stop:
        model.load_state_dict(best)
    return model, history, {"best_epoch": best_epoch, "epochs_run": epoch + 1, "train_seconds": time.perf_counter() - started}


def inference_ms(model: nn.Module) -> float:
    """Time to classify one window on this machine's CPU."""
    x = torch.zeros(1, data.WINDOW_FRAMES, 13, 3)
    model.eval()
    with torch.no_grad():
        for _ in range(10):
            model(x)
        start = time.perf_counter()
        for _ in range(100):
            model(x)
    return (time.perf_counter() - start) * 10.0


def plot_history(histories: dict[str, dict], path: Path) -> None:
    fig, axes = plt.subplots(1, 2, figsize=(12, 4.5))
    for name, h in histories.items():
        line, = axes[0].plot(h["train_loss"], label=f"{name} train")
        axes[0].plot(h["val_loss"], "--", color=line.get_color(), label=f"{name} val")
        axes[1].plot(h["train_acc"], color=line.get_color(), label=f"{name} train")
        axes[1].plot(h["val_acc"], "--", color=line.get_color(), label=f"{name} val")
    axes[0].set(title="Loss (solid = train, dashed = validation)", xlabel="epoch", ylabel="cross-entropy")
    axes[1].set(title="Window accuracy", xlabel="epoch", ylabel="accuracy", ylim=(0, 1.02))
    axes[1].legend(fontsize=7, loc="lower right")
    fig.tight_layout()
    fig.savefig(path, dpi=130)
    plt.close(fig)


def plot_confusion(confusion: list[list[int]], title: str, path: Path) -> None:
    matrix = np.array(confusion)
    fig, ax = plt.subplots(figsize=(6, 5.2))
    ax.imshow(matrix, cmap="Blues")
    labels = [d.replace("IMG_", "") for d in data.DANCES]
    ax.set(xticks=range(len(labels)), yticks=range(len(labels)), xticklabels=labels, yticklabels=labels,
           xlabel="predicted", ylabel="true", title=title)
    for i in range(len(labels)):
        for j in range(len(labels)):
            if matrix[i, j]:
                ax.text(j, i, matrix[i, j], ha="center", va="center", color="white" if matrix[i, j] > matrix.max() / 2 else "black", fontsize=8)
    fig.tight_layout()
    fig.savefig(path, dpi=130)
    plt.close(fig)


def run(test_sessions: list[str], experiments: list[Experiment] = EXPERIMENTS, recordings: Path = data.RECORDINGS_DIR,
        out_dir: Path | None = None, seed: int = 0) -> Path:
    clips = data.load_recordings(recordings)
    if not clips:
        raise SystemExit(f"No recordings in {recordings}. Play the game with SALTARE_RECORD_AS set first.")
    train, val, test = data.split_by_session(clips, test_sessions, seed=seed)
    references = data.load_references()  # another dancer: never trained on
    out_dir = out_dir or EXPERIMENTS_DIR / time.strftime("%Y%m%d-%H%M%S")
    out_dir.mkdir(parents=True, exist_ok=True)
    print(data.summary(clips))
    print(f"\nclips: train {len(train)}, validation {len(val)}, test {len(test)} (sessions {test_sessions}), reference dancer {len(references)}")

    results, histories = {}, {}
    for exp in experiments:
        print(f"\n== {exp.name} ==")
        model, history, info = train_one(exp, train, val, seed)
        histories[exp.name] = history
        result = {
            "config": asdict(exp), **info,
            "parameters": sum(p.numel() for p in model.parameters()),
            "inference_ms_per_window": inference_ms(model),
            "validation": evaluate(model, val),
            "test": evaluate(model, test),
            "reference_dancer": evaluate(model, references),
        }
        results[exp.name] = result
        torch.save(model.state_dict(), out_dir / f"{exp.name}.pt")
        for split in ("test", "reference_dancer"):
            if result[split]:
                plot_confusion(result[split]["clip"]["confusion"], f"{exp.name}: {split} (per clip)", out_dir / f"confusion_{exp.name}_{split}.png")
        print({k: round(result[k]["clip"]["accuracy"], 3) for k in ("validation", "test", "reference_dancer") if result[k]})

    plot_history(histories, out_dir / "training_curves.png")
    (out_dir / "results.json").write_text(json.dumps({
        "split": {"test_sessions": test_sessions, "train_clips": len(train), "val_clips": len(val), "test_clips": len(test),
                  "train_sessions": sorted({c.session for c in train}), "data_summary": data.summary(clips)},
        "histories": histories, "results": results,
    }, indent=2), encoding="utf-8")
    write_table(results, out_dir / "results.md")
    print(f"\nwrote {out_dir}")
    return out_dir


def run_cv(experiments: list[Experiment] = EXPERIMENTS, recordings: Path = data.RECORDINGS_DIR, epochs: int = 80,
           out_dir: Path | None = None, seed: int = 0) -> Path:
    """Leave-one-session-out cross-validation, for when there are too few clips to hold out a validation set.

    Each fold trains on all sessions but one, for a fixed number of epochs, and tests on the session left out.
    Every clip is tested exactly once. A final model trained on every session is then tested on the
    reference dancer, a person never seen in training.
    """
    clips = data.load_recordings(recordings)
    if not clips:
        raise SystemExit(f"No recordings in {recordings}. Play the game with SALTARE_RECORD_AS set first.")
    sessions = sorted({c.session for c in clips})
    references = data.load_references()
    classes = len(data.DANCES)
    out_dir = out_dir or EXPERIMENTS_DIR / time.strftime("cv-%Y%m%d-%H%M%S")
    out_dir.mkdir(parents=True, exist_ok=True)
    print(data.summary(clips))
    print(f"\nleave-one-session-out over {sessions}, {epochs} epochs per fold; final model tested on the reference dancer")

    results, histories = {}, {}
    for exp in experiments:
        exp = Experiment(**{**asdict(exp), "max_epochs": epochs})
        print(f"\n== {exp.name} ==")
        folds, fold_histories = [], []
        true_all, pred_all, win_true, win_pred = [], [], [], []
        for held_out in sessions:
            train = [c for c in clips if c.session != held_out]
            test = [c for c in clips if c.session == held_out]
            model, history, info = train_one(exp, train, test, seed, early_stop=False)
            fold_histories.append(history)
            result = evaluate(model, test)
            folds.append({"held_out": held_out, "clip_accuracy": result["clip"]["accuracy"],
                          "window_accuracy": result["window"]["accuracy"], "train_seconds": info["train_seconds"],
                          "errors": result["clip_errors"]})
            x, y, owner = data.to_arrays(test)
            probs = predict(model, x)
            win_true.append(y)
            win_pred.append(probs.argmax(1))
            true_all += [c.label for c in test]
            pred_all += [int(probs[owner == i].mean(0).argmax()) for i in range(len(test))]
            print(f"  test on {held_out}: clip acc {folds[-1]['clip_accuracy']:.3f}, window acc {folds[-1]['window_accuracy']:.3f}")
        # curves: the mean over folds; "val" here is the left-out session
        histories[exp.name] = {k: np.mean([h[k] for h in fold_histories], axis=0).tolist() for k in fold_histories[0]}
        final, _, info = train_one(exp, clips, [], seed, early_stop=False)
        torch.save(final.state_dict(), out_dir / f"{exp.name}.pt")
        accs = [f["clip_accuracy"] for f in folds]
        results[exp.name] = {
            "config": asdict(exp), "best_epoch": epochs, "train_seconds": info["train_seconds"],
            "parameters": sum(p.numel() for p in final.parameters()),
            "inference_ms_per_window": inference_ms(final),
            "folds": folds,
            "cv_clip_accuracy_mean": float(np.mean(accs)), "cv_clip_accuracy_std": float(np.std(accs)),
            "cv_clip": metrics(np.array(true_all), np.array(pred_all), classes),
            "cv_window": metrics(np.concatenate(win_true), np.concatenate(win_pred), classes),
            "reference_dancer": evaluate(final, references),
        }
        r = results[exp.name]
        plot_confusion(r["cv_clip"]["confusion"], f"{exp.name}: cross-validation (per clip)", out_dir / f"confusion_{exp.name}_cv.png")
        plot_confusion(r["reference_dancer"]["clip"]["confusion"], f"{exp.name}: reference dancer (per clip)", out_dir / f"confusion_{exp.name}_reference_dancer.png")
        print(f"  CV clip acc {r['cv_clip_accuracy_mean']:.3f} +- {r['cv_clip_accuracy_std']:.3f}, macro-F1 {r['cv_clip']['macro_f1']:.3f}; "
              f"reference dancer clip acc {r['reference_dancer']['clip']['accuracy']:.3f}")

    plot_history(histories, out_dir / "training_curves.png")
    (out_dir / "results.json").write_text(json.dumps({
        "method": "leave-one-session-out", "sessions": sessions, "epochs": epochs,
        "data_summary": data.summary(clips), "histories": histories, "results": results,
    }, indent=2), encoding="utf-8")
    lines = ["| Experiment | Model | Augment | LR | CV clip acc (mean ± std) | CV macro-F1 (clip) | CV window acc "
             "| Reference dancer acc (clip) | Reference macro-F1 | Params | Train s (all data) | Inference ms |",
             "|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for name, r in results.items():
        c = r["config"]
        lines.append(f"| {name} | {c['model']} | {c['augment']} | {c['lr']} | {r['cv_clip_accuracy_mean']:.3f} ± {r['cv_clip_accuracy_std']:.3f} | "
                     f"{r['cv_clip']['macro_f1']:.3f} | {r['cv_window']['accuracy']:.3f} | {r['reference_dancer']['clip']['accuracy']:.3f} | "
                     f"{r['reference_dancer']['clip']['macro_f1']:.3f} | {r['parameters']:,} | {r['train_seconds']:.0f} | {r['inference_ms_per_window']:.2f} |")
    (out_dir / "results.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"\nwrote {out_dir}")
    return out_dir


def write_table(results: dict, path: Path) -> None:
    def cell(result: dict, split: str, level: str, key: str) -> str:
        return f"{result[split][level][key]:.3f}" if result.get(split) else "-"

    lines = ["| Experiment | Model | Augment | LR | Best epoch | Val acc (clip) | Test acc (clip) | Test macro-F1 (clip) "
             "| Reference dancer acc (clip) | Params | Train s | Inference ms |",
             "|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for name, r in results.items():
        c = r["config"]
        lines.append(f"| {name} | {c['model']} | {c['augment']} | {c['lr']} | {r['best_epoch']} | "
                     f"{cell(r, 'validation', 'clip', 'accuracy')} | {cell(r, 'test', 'clip', 'accuracy')} | "
                     f"{cell(r, 'test', 'clip', 'macro_f1')} | {cell(r, 'reference_dancer', 'clip', 'accuracy')} | "
                     f"{r['parameters']:,} | {r['train_seconds']:.0f} | {r['inference_ms_per_window']:.2f} |")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--summary", action="store_true", help="only count the recorded clips")
    parser.add_argument("--test-sessions", nargs="+", help="recording folders kept apart for the final test")
    parser.add_argument("--recordings", type=Path, default=data.RECORDINGS_DIR)
    parser.add_argument("--only", nargs="+", help="run only these experiments, by name")
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--cv", action="store_true", help="leave-one-session-out cross-validation (for few clips per session)")
    parser.add_argument("--epochs", type=int, default=80, help="epochs per fold with --cv")
    args = parser.parse_args()
    if args.summary:
        print(data.summary(data.load_recordings(args.recordings)))
        return
    experiments = [e for e in EXPERIMENTS if not args.only or e.name in args.only]
    if args.cv:
        run_cv(experiments, args.recordings, args.epochs, seed=args.seed)
        return
    sessions = sorted({p.name for p in args.recordings.iterdir() if p.is_dir()}) if args.recordings.exists() else []
    test_sessions = args.test_sessions or sessions[-1:]
    run(test_sessions, experiments, args.recordings, seed=args.seed)


if __name__ == "__main__":
    main()

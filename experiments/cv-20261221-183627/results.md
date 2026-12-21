| Experiment | Model | Augment | LR | CV clip acc (mean ± std) | CV macro-F1 (clip) | CV window acc | Reference dancer acc (clip) | Reference macro-F1 | Params | Train s (all data) | Inference ms |
|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline_mlp | mlp | False | 0.001 | 0.185 ± 0.105 | 0.126 | 0.176 | 0.333 | 0.267 | 133,769 | 1 | 0.03 |
| E1_gru | gru | False | 0.001 | 0.148 ± 0.052 | 0.089 | 0.163 | 0.444 | 0.304 | 42,633 | 7 | 0.86 |
| E2_gru_augment | gru | True | 0.001 | 0.222 ± 0.091 | 0.166 | 0.181 | 0.444 | 0.341 | 42,633 | 7 | 0.82 |
| E3_cnn_augment | cnn | True | 0.001 | 0.333 ± 0.091 | 0.300 | 0.299 | 0.556 | 0.463 | 33,929 | 3 | 0.15 |
| E4_gru_augment_lr1e-4 | gru | True | 0.0001 | 0.148 ± 0.052 | 0.087 | 0.154 | 0.222 | 0.089 | 42,633 | 7 | 0.91 |

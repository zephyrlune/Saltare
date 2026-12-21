| Model | ms/frame (mean) | FPS | Detection rate | Joints seen /13 | Mean confidence | Jitter (lower = steadier) | File MB | Parameters |
|---|---|---|---|---|---|---|---|---|
| MediaPipe Lite | 17.3 | 57.9 | 100.0% | 13.0 | 0.971 | 0.0428 | 5.8 | n/a |
| MediaPipe Full | 20.6 | 48.5 | 100.0% | 13.0 | 0.975 | 0.0337 | 9.4 | n/a |
| YOLO26n-pose | 38.3 | 26.1 | 100.0% | 12.9 | 0.989 | 0.0516 | 7.9 | 3,679,464 |

| Pair | Mean distance (shoulder widths) | Share within 0.2 | Joints compared |
|---|---|---|---|
| MediaPipe Lite vs MediaPipe Full | 0.058 | 98.0% | 24099 |
| MediaPipe Lite vs YOLO26n-pose | 0.094 | 94.6% | 23987 |
| MediaPipe Full vs YOLO26n-pose | 0.082 | 96.2% | 23999 |

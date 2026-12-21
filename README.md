# Saltare

![Home](docs/screenshots/home.jpg)

A webcam dance game for kids. A character dances on screen, the player copies the moves, and each of the three rounds gets a score.

## How it works

1. Each reference dance video is run through MediaPipe once, and the 13 joint positions per frame are saved to `output/IMG_*_pose.npz`.
2. During play, the frontend sends webcam frames to the backend, which extracts the player's pose with the same model.
3. The player's pose is compared with the reference and turned into a score from 0 to 100.
4. After round 3 the total is saved to the leaderboard. Only a dancer's best score is kept.

The dancing characters (bunny, kitty, froggy) were animated in Blender to follow the reference dancers, then rendered to video.

## Scoring

The score is rule-based, not learned:

| Part | Weight | What it checks |
| --- | --- | --- |
| Motion | 0.6 | Do the arms move like the reference? (correlation of wrist and elbow paths) |
| Pose | 0.2 | Distance between joints after normalizing body size, arms weighted higher |
| Timing | 0.2 | Up to 1.2 s late is free, then less up to 2 s |

A mirrored pose also counts, since kids often copy like a mirror.

## Move classifier (experiment)

We also trained a small model to recognize which of the 9 moves is being danced, using 13 joints over 25 frames (10 fps). The data was recorded through the game itself, so only keypoints are saved, never video: 27 clips from one player across 3 sessions. Public dance datasets (e.g. AIST++) have adult professional dancers doing different moves, so they don't match our 9 kid moves.

Leave-one-session-out CV, chance is 11%:

| Experiment | CV accuracy | Reference dancers |
| --- | --- | --- |
| Baseline MLP | 18.5% | 33.3% |
| E1 GRU | 14.8% | 44.4% |
| E2 GRU + augmentation | 22.2% | 44.4% |
| E3 1D-CNN + augmentation | **33.3%** | **55.6%** |
| E4 GRU + aug, lr 1e-4 | 14.8% | 22.2% |

The data is too small for the classifier to be used in the game yet, so `WEIGHT_CLASSIFIER` is 0. Details and commands are in [`training/README.md`](training/README.md). Results are in `experiments/`.

## Pose model comparison

Run on 9 dance videos (1,860 frames) on a 4-core CPU:

| Model | ms/frame | Jitter |
| --- | --- | --- |
| MediaPipe Lite | 17.3 | 0.043 |
| **MediaPipe Full** (used) | 20.6 | **0.034** |
| YOLO26n-pose | 38.3 | 0.052 |

All three found the dancer in every frame. Full is a bit slower than Lite but the most stable.

## Profiles and leaderboard

![New dancer](docs/screenshots/new-dancer.jpg)

No accounts or passwords. A player picks a name and a buddy, and the profile is stored in the browser. Each device signs in to Firebase anonymously. [`firestore.rules`](firestore.rules) only lets the device that made a dancer update it, keeps scores between 0 and 100, and never lowers a best score.

![Result](docs/screenshots/result.jpg)
![Leaderboard](docs/screenshots/leaderboard.jpg)

## Tech stack

React + Vite, FastAPI, MediaPipe Pose Landmarker, OpenCV, NumPy, PyTorch, Firebase (Firestore + Anonymous Auth), Blender.

## Running it

Backend:

```powershell
pip install -r requirements.txt
python -m uvicorn backend.main:app --reload --port 8000
```

Frontend (put your Firebase config in `frontend/.env`):

```
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
```

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

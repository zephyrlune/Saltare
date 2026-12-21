# Classifier gerakan

Model yang ditrain sendiri untuk mengenali 1 dari 9 gerakan dari urutan keypoint (13 sendi dari MediaPipe).

## 1. Kumpulin data lewat game

Jalankan backend dengan nama sesi (orang + nomor sesi). Hanya keypoint yang disimpan, tidak ada video atau foto.

```powershell
$env:SALTARE_RECORD_AS = "van_s1"
python -m uvicorn backend.main:app --port 8000
```

Main game seperti biasa. Setiap ronde disimpan ke `data/recordings/van_s1/` saat game selesai.
Untuk memilih 3 gerakan per game, buka `http://localhost:5173/?dances=IMG_5205,IMG_5207,IMG_5208`.

Saran: 3 sesi (`van_s1`, `van_s2`, `van_s3`) dengan kondisi beda (baju, cahaya, jarak ke kamera),
tiap gerakan sekitar 3 kali per sesi. Cek jumlahnya dengan:

```powershell
python -m training.train --summary
```

## 2. Training dan eksperimen

```powershell
pip install torch matplotlib
python -m training.train --test-sessions van_s3
```

Atau jalankan `notebooks/03_train_move_classifier.ipynb`. Hasilnya ada di `experiments/<waktu>/`:
`results.md` (tabel perbandingan), `training_curves.png`, `confusion_*.png`, `results.json`, dan bobot model `*.pt`.

| Eksperimen | Yang diubah |
|---|---|
| baseline_mlp | MLP, tanpa augmentasi, lr 1e-3 |
| E1_gru | arsitektur: GRU (urutan waktu) |
| E2_gru_augment | + augmentasi (mirror, rotasi, skala, tempo, noise, joint hilang) |
| E3_cnn_augment | arsitektur: 1D-CNN |
| E4_gru_augment_lr1e-4 | learning rate 1e-4 |

Split: sesi di `--test-sessions` tidak pernah dipakai training. Validasi diambil 20% klip per gerakan dari sesi lain.
Penari di video referensi (`output/IMG_*_pose.npz`) adalah orang lain, jadi jadi test tambahan untuk generalisasi ke orang baru.

## 3. Bandingin pose estimator (MediaPipe Lite vs Full vs YOLO26n)

```powershell
pip install ultralytics
python -m training.compare_pose path\ke\video_orang.mp4
```

Butuh video orang beneran (video karakter kartun nggak bisa). Tanpa label sendi manual, yang diukur:
kecepatan (ms/frame), detection rate, jumlah sendi kelihatan, jitter (kestabilan), ukuran model,
dan seberapa dekat titik antar model. Hasil di `experiments/pose-compare-<waktu>/`.

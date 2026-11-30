# Uji pemisah vokal — Fase 1 (v1)

Halaman statis untuk mengukur Spleeter 2-stem (fp32, fp16, int8), UVR_MDXNET_9482, dan Kim Vocal 2 di browser. Bukan pemutar. Tidak memakai WebGPU.

## Isi

- `index.html` — UI bahasa Indonesia
- `worker.js` — inferensi ONNX Runtime Web 1.22.0, hanya WASM, di dalam Worker
- `dsp.js` — FFT dan STFT (MDX dan Spleeter tidak memakai rumus yang sama)
- `coi-serviceworker.js` — header COOP/COEP supaya thread WASM > 1 bisa hidup di GitHub Pages

Model tidak ikut di ZIP. Halaman mengunduhnya dari Hugging Face (CORS `*`). Ukuran byte sama dengan rilis sherpa-onnx; aset GitHub tidak mengirim `Access-Control-Allow-Origin`, jadi tidak dipakai.

## Unggah ke GitHub Pages

1. Buat repositori publik, unggah **isi** ZIP ini ke akar repositori (bukan folder tersarang), commit.
2. Settings → Pages → Deploy from branch → branch `main`, folder `/ (root)` → Save.
3. Buka URL Pages sebagai halaman paling atas (bukan iframe). Kunjungan pertama memuat ulang sekali agar service worker isolasi aktif. Multi-thread gagal kalau dibuka dengan `?nocoi=1` atau sebagai `file://`.

## Cara uji di iPhone

Pilih video MP4/MOV (AAC) yang lebih panjang dari 1 menit 15 detik. Halaman mengambil 15 detik mulai detik ke-60, tanpa men-decode seluruh film. Untuk tiap model: Siapkan dengan 1 thread, Uji 3 kali, catat RTF, Lepas model, lalu ulangi dengan 3 thread. Dengarkan tombol Putar dan unduh WAV.

RTF = waktu STFT + inferensi + ISTFT, dibagi 15 detik. Padding bingkai Spleeter masuk pembilang.

## Yang sudah dicek di mesin penyusun, dan yang belum

Sudah: URL dan ukuran byte (dan SHA-256) keenam berkas Spleeter plus 9482 dan Kim; bentuk tensor ONNX (Spleeter masukan/keluaran float32 meski bobot fp16 atau int8); FFT 4096/6144/7680 dan bolak-balik STFT (galat bagian dalam sekitar 1e-7). Belum: RTF di iPhone, apakah kernel fp16/int8 WASM benar-benar jalan di Safari, dan apakah 3 thread tetap aktif setelah HP panas. Kalau sesi gagal, pesan error asli ditampilkan — jangan dianggap lolos.

# Vokal sepanjang berkas (fase 2, v2)

Halaman statis. Memproses seluruh audio, menyimpan vokal tiap 2 menit, lalu bisa digabung. Bukan pemutar video. Tidak memakai WebGPU.

## Isi

- `index.html` — halaman
- `worker.js` — inferensi WASM, satu model
- `dsp.js` — FFT / STFT
- `coi-serviceworker.js` — COOP/COEP supaya thread lebih dari 1

Model tidak ada di ZIP. Diunduh dari Hugging Face (ukuran dan SHA-256 dicek). Aset rilis GitHub tidak dipakai: respons HTTP 200-nya tidak mengirim Access-Control-Allow-Origin.

## Model

Spleeter 2-stem fp32, fp16, dan int8 (vokal dan iringan, soft-mask). UVR_MDXNET_9482. Kim Vocal 2. Satu model per jalan. Jangan jalankan dua berkas sekaligus.

Pecahan 2 menit dikumpulkan dari jendela sekitar 15 detik. Float dibuang setelah WAV 16-bit tertulis. Kalau browser mengizinkan, WAV disimpan di OPFS lalu dilepas dari memori. MDX menyambung pada kisi chunk yang sama dengan berkas utuh. Spleeter memakai hop 1024 dari sampel 0, dengan konteks di kiri dan kanan.

Video panjang harus MP4/MOV AAC. Berkas lain hanya kalau di bawah 40 MB, dan setelah decode tidak lebih dari 8 menit.

## GitHub Pages

1. Unggah isi ZIP ini ke root repositori (berkasnya langsung di root).
2. Settings → Pages → branch `main`, folder `/ (root)`.
3. Buka URL situs di tab paling atas, lalu muat ulang sekali.

`?nocoi=1` mematikan isolasi. Di dalam iframe, multi-thread tidak dinyalakan.

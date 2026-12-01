# Vokal sepanjang berkas (fase 2, v2)

Halaman statis. Memproses seluruh audio, menyimpan vokal tiap 2 menit, lalu bisa digabung. Bukan pemutar video. Tidak memakai WebGPU.

## Isi

- `index.html` — halaman
- `worker.js` — inferensi WASM, satu model
- `dsp.js` — FFT / STFT
- `exporter.js` — ekspor: pecahan durasi, WAV, MP3, AAC/M4A (muxer M4A sendiri), resampler
- `encoder.js` — worker MP3 (lamejs dimuat dari jsDelivr hanya saat MP3 dipilih)
- `coi-serviceworker.js` — COOP/COEP supaya thread lebih dari 1

Model tidak ada di ZIP. Diunduh dari Hugging Face (ukuran dan SHA-256 dicek). Aset rilis GitHub tidak dipakai: respons HTTP 200-nya tidak mengirim Access-Control-Allow-Origin.

## Model

Spleeter 2-stem fp32, fp16, dan int8 (vokal dan iringan, soft-mask). UVR_MDXNET_9482. Kim Vocal 2. Satu model per jalan. Jangan jalankan dua berkas sekaligus.

Pecahan 2 menit dikumpulkan dari jendela sekitar 15 detik. Float dibuang setelah WAV 16-bit tertulis. Kalau browser mengizinkan, WAV disimpan di OPFS lalu dilepas dari memori. MDX menyambung pada kisi chunk yang sama dengan berkas utuh. Spleeter memakai hop 1024 dari sampel 0, dengan konteks di kiri dan kanan.

Video panjang harus MP4/MOV AAC. Berkas lain hanya kalau di bawah 40 MB, dan setelah decode tidak lebih dari 8 menit.

## Ekspor

Kartu Ekspor memakai pecahan 2 menit yang sudah jadi, tanpa memproses ulang. Pecah per 2 menit, 5 menit, custom (menit), atau tanpa pecah. Format: WAV (sample rate 44,1 / 32 / 22,05 kHz), MP3 (96-320 kbps), AAC/M4A (96-256 kbps, hanya muncul kalau browser punya WebCodecs AudioEncoder AAC). WAV 44,1 kHz dirakit dari potongan Blob di penyimpanan, tidak dibaca ke memori. Pengaturan terakhir disimpan di localStorage.

## GitHub Pages

1. Unggah isi ZIP ini ke root repositori (berkasnya langsung di root).
2. Settings → Pages → branch `main`, folder `/ (root)`.
3. Buka URL situs di tab paling atas, lalu muat ulang sekali.

`?nocoi=1` mematikan isolasi. Di dalam iframe, multi-thread tidak dinyalakan.

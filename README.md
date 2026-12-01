# Vokal sepanjang berkas (fase 2, v5)

Halaman statis. Memproses seluruh audio, menyimpan vokal tiap 2 menit, lalu bisa digabung. Bukan pemutar video. Tidak memakai WebGPU.

## Isi

- `index.html` — halaman
- `worker.js` — inferensi WASM, satu model
- `dsp.js` — FFT / STFT
- `mp4mux.js` — pembaca dan penulis MP4/MOV: ganti audio tanpa encode ulang video
- `exporter.js` — ekspor: pecahan durasi, WAV, MP3, AAC/M4A (muxer M4A sendiri), resampler
- `encoder.js` — worker MP3 (lamejs dimuat dari jsDelivr hanya saat MP3 dipilih)
- `coi-serviceworker.js` — COOP/COEP supaya thread lebih dari 1

Model tidak ada di ZIP. Diunduh dari Hugging Face (ukuran dan SHA-256 dicek). Aset rilis GitHub tidak dipakai: respons HTTP 200-nya tidak mengirim Access-Control-Allow-Origin.

## Model

Spleeter 2-stem fp32, fp16, dan int8 (vokal dan iringan, soft-mask). UVR_MDXNET_9482. Kim Vocal 2. Satu model per jalan. Jangan jalankan dua berkas sekaligus.

Pecahan (default 2 menit) dikumpulkan dari jendela sekitar 15 detik. Float dibuang setelah WAV 16-bit tertulis. Penyimpanan hasil berurutan: OPFS, IndexedDB, lalu fallback memori terbatas 128 MiB. MDX menyambung pada kisi chunk yang sama dengan berkas utuh. Spleeter memakai hop 1024 dari sampel 0, dengan konteks di kiri dan kanan.

Video panjang harus MP4/MOV AAC. Berkas lain hanya kalau di bawah 40 MB, dan setelah decode tidak lebih dari 8 menit.

## Ekspor

Kartu Ekspor memakai pecahan 2 menit yang sudah jadi, tanpa memproses ulang. Pecah per 2 menit, 5 menit, custom (menit), atau tanpa pecah. Format: WAV (sample rate 44,1 / 32 / 22,05 kHz), MP3 (96-320 kbps), AAC/M4A (96-256 kbps, hanya muncul kalau browser punya WebCodecs AudioEncoder AAC). WAV 44,1 kHz dirakit dari potongan Blob di penyimpanan, tidak dibaca ke memori. Pengaturan terakhir disimpan di localStorage.

## Video

Impor MP4/MOV (H.264 atau HEVC), audionya diproses seperti biasa. Setelah selesai, kartu Video bisa memasukkan vokal ke video: track video disalin apa adanya, audio lama dibuang dari daftar track, audio baru dienkode AAC lewat WebCodecs. Berkas asli disalin sebagai potongan Blob (tidak dibaca ke memori), jadi hasilnya kira-kira ukuran video asli ditambah audio baru (data audio lama masih ada di berkas tetapi tidak dipakai). Hasil MP4 atau MOV, moov di depan.

Batas: video VP9/AV1 dan MKV/WebM/AVI tidak bisa digabung, hanya ekspor audio. MP4 terfragmentasi ditolak. Hasil di atas 4 GB belum didukung. Audio asli AAC dan MP3 dibaca per potongan; kodek lain hanya lewat jalur berkas di bawah 40 MB.

## GitHub Pages

1. Unggah isi ZIP ini ke root repositori (berkasnya langsung di root).
2. Settings → Pages → branch `main`, folder `/ (root)`.
3. Buka URL situs di tab paling atas, lalu muat ulang sekali.

`?nocoi=1` mematikan isolasi. Di dalam iframe, multi-thread tidak dinyalakan.

## Perubahan v5

Fase A:
- Pratinjau tidak lagi hilang saat memilih MOV. Pratinjau memakai salinan MP4 dengan isi sama; file unduhan tetap format pilihan. Kalau pratinjau gagal diputar, muncul pesan, dan file tetap bisa diunduh.
- Teks "Info teknis" (diagnostik encoder) sekarang punya baris sendiri dan tidak tertimpa. Versi halaman tampil di footer, dan skrip dimuat dengan parameter versi agar tidak memakai cache lama GitHub Pages.
- Muxer: `esds` lengkap (bufferSize, bitrate), `elst` untuk membuang priming AAC (nominal 2112 sampel; v5.2 menyesuaikan dengan sampel ekstra yang benar-benar tersedia), dan trek audio gaya QuickTime (`hdlr` mhlr/dhlr) untuk hasil MOV. M4A hasil ekspor ikut memakai `elst`.
- Pembanding audio: pilihan "Audio hasil" dan "Audio asli" di pratinjau, waktu putar dipertahankan saat berpindah.
- Geser audio (ms) untuk koreksi sinkron manual. Mengubah format atau geser menyusun ulang hasil tanpa encode ulang.

Fase B (Batch 3):
- Nama file hasil bisa diisi sendiri.
- Perkiraan ukuran memakai ukuran blok data asli, moov, dan audio baru.
- Video yang hasilnya diperkirakan di atas 4 GB ditolak sejak awal dengan pesan jelas.

Diuji dengan ffmpeg/ffprobe (decode OK): H.264 MOV, HEVC (hvc1) MOV dan MP4, H.264 dengan audio MP3, video tanpa audio, moov di akhir berkas, geser audio. MP4 terfragmentasi ditolak dengan pesan. Belum diuji di Safari/iPhone: pemutaran MOV, M4A di VLC dan iPhone, nilai priming 2112.

## Perubahan v5.1
- Panjang pecahan saat proses bisa dipilih: 2, 5, 10 menit, atau custom (0,5 sampai 15 menit, kelipatan 15 detik). Tidak ada pilihan "tanpa batas" karena tiap pecahan ditampung utuh di memori sampai selesai. Ekspor di bawah memakai rentang sampel, jadi tetap bebas dipecah ulang (2 menit, 5 menit, dst) berapa pun panjang pecahan prosesnya.


## Perubahan v5.2

- Mengganti berkas sumber membuang hasil/pecahan sebelumnya, membersihkan OPFS dan IndexedDB, mengosongkan pemutar, serta melepas URL objek pratinjau agar hasil dari berkas lama tidak ikut diekspor ke berkas baru.
- Model yang diambil dari cache maupun jaringan wajib lolos pemeriksaan ukuran dan SHA-256. Model yang gagal validasi ditolak sebelum diteruskan ke ONNX Worker atau ditulis ke cache. Cache lama yang tidak cocok dibuang.
- Unduhan model dapat dibatalkan memakai `AbortController`, termasuk saat pembacaan stream.
- Penyimpanan hasil memakai OPFS, dengan fallback IndexedDB dan fallback RAM yang dibatasi 128 MiB. Perkiraan kebutuhan penyimpanan ditampilkan sebelum proses; metadata durasi berkas non-MP4 diperiksa sebelum decode utuh.
- Resampler WAV 32/22,05 kHz dan resampler input memakai low-pass windowed-sinc Blackman, bukan interpolasi linear. Resampler streaming mempertahankan konteks di batas potongan dan melakukan flush di akhir.
- AAC priming disesuaikan bila encoder hanya menyediakan jumlah sampel ekstra yang lebih kecil dari nilai nominal 2112. Aplikasi tidak memangkas lebih banyak sampel daripada yang tersedia; nilai terpakai tercatat pada diagnostik dan ditampilkan sebagai catatan untuk pemeriksaan sinkronisasi.
- Parser top-level MP4 memvalidasi panjang box dan menolak struktur terpotong/tidak valid. Muxer juga memeriksa batas ukuran 32-bit/4 GB sebelum menulis `mdat`.
- Worker menggunakan ulang buffer Float32Array yang ditransfer, untuk menghindari salinan memori yang tidak diperlukan.
- Menambahkan `tests/self-test.js` untuk DSP, resampling, WAV, normalisasi AAC, M4A/MP4/MOV, posisi `moov`, video tanpa audio, MP4 terfragmentasi, dan validasi struktur.
- Model ONNX yang sudah tervalidasi ditransfer langsung ke Worker agar tidak membuat salinan penuh kedua.

### QA v5.2

Lingkungan uji: Node.js v22.16.0, FFmpeg/ffprobe 7.x. `node tests/self-test.js` lulus pada pengujian DSP, resampler (termasuk uji batas potongan), ekspor WAV 22,05 kHz, normalisasi AAC, pembuatan M4A, remux MP4 H.264 + AAC, MP4 dengan `moov` di akhir, dan penolakan box MP4 yang rusak. Hasil M4A/MP4 diuji dengan `ffprobe` dan didekode penuh oleh FFmpeg.

Belum diuji pada perangkat: iOS Safari/iPhone, OPFS/IndexedDB fallback browser, pengunduhan model Hugging Face, inferensi ONNX aktual, dan `AudioEncoder` WebCodecs milik Safari. Karena itu pemeriksaan AAC priming di perangkat dan perilaku unduhan iPhone masih memerlukan QA manual.

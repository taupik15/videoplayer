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

Pecahan 2 menit dikumpulkan dari jendela sekitar 15 detik. Float dibuang setelah WAV 16-bit tertulis. Kalau browser mengizinkan, WAV disimpan di OPFS lalu dilepas dari memori. MDX menyambung pada kisi chunk yang sama dengan berkas utuh. Spleeter memakai hop 1024 dari sampel 0, dengan konteks di kiri dan kanan.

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
- Teks "Info teknis" (diagnostik encoder) sekarang punya baris sendiri dan tidak tertimpa. Versi halaman tampil di footer, dan skrip dimuat dengan `?v=5` supaya tidak memakai cache lama GitHub Pages.
- Muxer: `esds` lengkap (bufferSize, bitrate), `elst` untuk membuang priming AAC (2112 sampel), dan trek audio gaya QuickTime (`hdlr` mhlr/dhlr) untuk hasil MOV. M4A hasil ekspor ikut memakai `elst`.
- Pembanding audio: pilihan "Audio hasil" dan "Audio asli" di pratinjau, waktu putar dipertahankan saat berpindah.
- Geser audio (ms) untuk koreksi sinkron manual. Mengubah format atau geser menyusun ulang hasil tanpa encode ulang.

Fase B (Batch 3):
- Nama file hasil bisa diisi sendiri.
- Perkiraan ukuran memakai ukuran blok data asli, moov, dan audio baru.
- Video yang hasilnya diperkirakan di atas 4 GB ditolak sejak awal dengan pesan jelas.

Diuji dengan ffmpeg/ffprobe (decode OK): H.264 MOV, HEVC (hvc1) MOV dan MP4, H.264 dengan audio MP3, video tanpa audio, moov di akhir berkas, geser audio. MP4 terfragmentasi ditolak dengan pesan. Belum diuji di Safari/iPhone: pemutaran MOV, M4A di VLC dan iPhone, nilai priming 2112.

## Perubahan v5.1
- Panjang pecahan saat proses bisa dipilih: 2, 5, 10 menit, atau custom (0,5 sampai 15 menit, kelipatan 15 detik). Tidak ada pilihan "tanpa batas" karena tiap pecahan ditampung utuh di memori sampai selesai. Ekspor di bawah memakai rentang sampel, jadi tetap bebas dipecah ulang (2 menit, 5 menit, dst) berapa pun panjang pecahan prosesnya.

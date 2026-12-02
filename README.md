# VideoPlayer v10.3.0 — Vocal Remover + Petik Link Import

Aplikasi web statis untuk memisahkan vokal dari audio/video secara lokal di browser. Fitur vocal-only tetap menggunakan **Spleeter**, **UVR 9482**, dan **Kim Vocal 2**. Tidak ada pemisahan instrumental, residual, atau remix.

## Perubahan v10.3.0

- **Fallback preview Cobalt**: setelah preview Petik Range proxy gagal, VideoPlayer mencoba stream CDN langsung, lalu Cobalt server pertama (`rue-cobalt.xenon.zone`) dan server kedua (`cobaltapi.cjs.nz`). Setiap URL hasil Cobalt diuji lewat elemen video; bila tidak dapat diputar, aplikasi melanjutkan ke server cadangan berikutnya.
- **Cobalt hanya untuk preview**: permintaan Cobalt memakai `videoQuality=720` untuk pratinjau. File penuh tetap diunduh melalui Petik API sesuai routing sosial/YouTube, memakai `quality=max` dan `format=original`. Tidak ada cookie atau kredensial akun yang dikirim.
- **Inspeksi otomatis setelah paste**: tombol Tempel dan paste melalui keyboard memulai pemeriksaan tautan secara otomatis. Tombol Periksa link tetap tersedia untuk pemeriksaan ulang manual.
- **Penanganan preview iOS**: status mencantumkan jalur preview yang sedang dicoba; sumber diberi batas waktu metadata agar stream yang menggantung dapat memicu fallback; referrer tidak dikirim ke sumber preview.
- **VP9 MP4 passthrough**: file MP4 non-fragmented dengan sample entry VP9 (`vp09`) dapat di-remux sambil menyalin paket video asli byte-identik. Video tidak di-encode ulang. MOV dinonaktifkan untuk VP9; pilihan output MP4 digunakan.
- **Diagnostik pemutaran**: bila browser tidak bisa memutar preview sumber, bagian Video menampilkan pesan yang menjelaskan kemungkinan keterbatasan codec, tanpa menganggap bahwa audio tidak dapat diproses.

## Alur penggunaan

1. Tempel tautan video publik pada panel **Impor video dari link**. Pemeriksaan otomatis berjalan setelah paste; atau tekan **Periksa link**.
2. VideoPlayer memeriksa peran `/health`, platform, metadata dan sumber preview. Jalur preview dicoba berurutan: Petik proxy → CDN langsung → Cobalt 1 → Cobalt 2.
3. Tekan **Unduh video penuh & impor**. Video penuh tetap diminta dari Petik API melalui `/api/download` dan token sementara `/api/file/{token}`.
4. Pilih model dan pengaturan, siapkan model, lalu proses vokal seperti biasa.
5. Setelah semua bagian vokal selesai, tekan **Simpan Vokal ke Video**.

Upload file dari perangkat tetap tersedia dan memakai jalur pemrosesan yang sama.

## Routing API

- YouTube **hanya** memakai `https://petik-universal-api-i3u5.onrender.com` dengan `role=youtube`.
- Semua platform sosial yang didukung selain YouTube memakai `https://petik-universal-api-masx.onrender.com` dengan fallback health-check ke `https://petik-universal-api.onrender.com` jika endpoint utama tidak sehat.
- Kedua endpoint Cobalt hanya dipakai untuk mencari URL preview alternatif. Mereka tidak menjadi kandidat untuk inspeksi Petik atau unduhan file penuh.

## Batasan penting

- Hanya tautan video publik satu item. Carousel/postingan beberapa media ditolak agar aplikasi tidak keliru mengimpor item pertama.
- Spotify, Apple Music, SoundCloud/audio-only, foto tunggal, tautan privat/login-required, konten dibatasi wilayah, atau sumber yang ditolak server tidak diimpor sebagai video.
- Preview tidak membuktikan file penuh tersedia. Preview dan download adalah operasi berbeda.
- Cobalt bergantung pada ketersediaan server, dukungan platform, CORS, serta kompatibilitas URL media hasilnya. Jika kedua server gagal, aplikasi tetap mengizinkan pengguna mencoba unduhan penuh Petik.
- Unduhan penuh tetap memakai `format=original`. Tidak ada pengurangan resolusi atau transcode otomatis.
- Remux memerlukan MP4/MOV non-fragmented, trek audio yang dapat dibaca, serta browser dengan WebCodecs AAC. H.264 dan HEVC dipertahankan tanpa encode ulang. VP9 sample entry `vp09` dalam MP4 juga dipertahankan byte-identik tanpa encode ulang; output VP9 hanya MP4, bukan MOV. Kompatibilitas playback VP9 tetap bergantung pada browser/perangkat.
- WebM/MKV, MP4 fragmented, AV1, atau codec lain yang tidak didukung dapat ditolak untuk ekspor video. Pengguna tetap dapat mengekspor vokal sebagai WAV/MP3/AAC. Aplikasi tidak diam-diam mengubah kualitas video.
- API menerapkan batas ukuran/durasi dari `/health`; browser harus menampung file sumber untuk proses lokal. Safari iOS dapat menangguhkan tab atau kehabisan memori untuk file besar.
- CORS dan layanan eksternal diuji dengan stub otomatis dalam sesi ini, bukan dengan pengujian produksi langsung. Status Render/Cobalt dari perangkat pengguna dapat berubah.

## Yang tetap tidak berubah

Model/bobot dan presisi model; pilihan 1/2/3 thread; pengaturan panjang pecahan termasuk Tanpa pecah; proses vocal-only; Stop/Resume; penyimpanan OPFS/IndexedDB; batch + ZIP; waktu proses aktual; ekspor WAV/MP3/AAC; preview video lokal; audio AAC hasil Vocal Remover; offset sinkronisasi; audio asli campur default 0%; tema cream/beige; dan upload lokal. Tidak ada stem instrumental/residual.

## QA

Jalankan:

```sh
node tests/self-test.js
node tests/petik-bridge-test.js
```

Self-test memeriksa DSP/resampling, format ekspor audio, MP4/MOV remux, VP9 MP4 passthrough dengan hash paket video identik, sintaks seluruh inline script, dan kontrak integrasi Petik/Cobalt. Petik bridge test menggunakan fetch tiruan untuk role routing, token file, serta respons Cobalt.

**Belum diuji pada perangkat fisik**: Safari iPhone, Chrome Android, playback URL Cobalt langsung, inferensi ONNX nyata, ketersediaan WebCodecs AAC target, serta respons API Render/Cobalt live. Lihat `IPHONE-MANUAL-QA.md`.

## Deploy GitHub Pages

1. Ekstrak ZIP rilis.
2. Unggah isi folder ZIP ke root repository GitHub Pages.
3. Pastikan `index.html`, `petik.js`, `worker.js`, `dsp.js`, `exporter.js`, `mp4mux.js`, `encoder.js`, `zip.js`, dan `coi-serviceworker.js` berada di lokasi relatif yang sama.
4. Buka melalui HTTPS. Multi-thread WASM membutuhkan secure context, cross-origin isolation, dan SharedArrayBuffer.
5. Pastikan `ALLOWED_ORIGINS` di Render mencakup origin GitHub Pages yang benar.

Tidak perlu Node.js, npm, atau build untuk deployment. Tidak ada commit/push GitHub yang dilakukan.

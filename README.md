# VideoPlayer v6.0 — pemisah vokal, remix audio, dan pengganti audio video

Aplikasi web statis untuk memproses audio/video secara lokal di browser menggunakan ONNX Runtime Web (WASM). Tidak memerlukan Node.js, npm, backend, atau proses build untuk dipasang. Ini bukan pemutar video biasa.

## Isi paket

- `index.html` — antarmuka, pemrosesan berkas, antrean, penyimpanan, dan ekspor.
- `worker.js` — inferensi ONNX/WASM dan pembentukan stem keluaran.
- `dsp.js` — FFT/STFT dan fungsi DSP.
- `exporter.js` — WAV/MP3/AAC, remix stem, trim, fade, resampling, dan AAC untuk video.
- `mp4mux.js` — pembacaan dan remux MP4/MOV tanpa encode ulang video.
- `encoder.js` — worker MP3 (lamejs dimuat dari jsDelivr saat MP3 dipilih).
- `zip.js` — pembuat ZIP tanpa dependensi eksternal untuk hasil batch.
- `coi-serviceworker.js` — isolasi lintas-origin agar browser yang mendukung dapat menjalankan WASM multi-thread.
- `tests/self-test.js` — pengujian regresi Node.js/FFmpeg untuk maintainer.
- `TESTING.md`, catatan rilis, status roadmap, dan instruksi QA perangkat.

Model ONNX tidak disertakan dalam ZIP. Model diunduh sesuai pilihan dari Hugging Face; ukuran dan SHA-256 diverifikasi sebelum dimuat ke Worker/cache.

## Model yang tersedia

Pilihan yang dipertahankan dari v5.2: Spleeter fp32/fp16/int8, UVR_MDXNET_9482, dan Kim Vocal 2. Hanya satu model digunakan pada satu waktu.

**Catatan penting tentang track instrumental:** pada v6.0, track instrumental umum dibentuk sebagai residu `audio sumber − vokal hasil model`. Ini memungkinkan dua track dipreview, diatur volumenya, dan diekspor. Residu bukan prediksi instrumental independen dari model dan dapat membawa artefak/kebocoran vokal. Hasil pemisahan Spleeter juga tetap bergantung pada model dan karakter musik sumber.

## Fitur v6.0

### Stabilitas dan penyimpanan

- Reset hasil, player, dan URL pratinjau ketika file diganti.
- Validasi ukuran dan SHA-256 model sebelum Worker/cache.
- Unduhan model dapat dibatalkan melalui `AbortController`.
- Hasil disimpan melalui OPFS, lalu IndexedDB, dengan fallback RAM dibatasi 128 MiB.
- Perkiraan kapasitas penyimpanan mempertimbangkan dua track.
- Peringatan ketika tab masuk background; browser tetap dapat menangguhkan proses jika iPhone dikunci atau Safari dibackground.

### Dua track dan pengaturan audio

- Setiap bagian menghasilkan track vokal serta instrumental residu.
- Preview dan unduh setiap track per bagian.
- Ekspor vokal saja, instrumental saja, atau campuran.
- Pengaturan gain independen untuk vokal/instrumental.
- Trim awal/akhir, fade in, dan fade out.
- Preview 30 detik dari setelan remix sebelum ekspor.
- Pengaturan ekspor terakhir disimpan di localStorage.
- WAV (44,1 / 32 / 22,05 kHz), MP3 (96–320 kbps), dan AAC/M4A (96–256 kbps saat browser menyediakan WebCodecs AAC).

### Penggantian audio video

- MP4/MOV didukung sesuai batas codec/container yang dijelaskan di bawah.
- Video disalin tanpa encode ulang; track audio baru dienkode AAC.
- Memilih vokal, instrumental residu, atau campuran untuk track audio pengganti.
- Dapat mencampur audio sumber dengan gain terpisah.
- Perubahan posisi audio (ms) dan pilihan MP4/MOV tetap tersedia.
- Pengaturan trim/fade berlaku pada audio yang diekspor; saat durasi audio dipotong, audio hasil dapat lebih pendek dari video.

### Batch dan antarmuka

- Tambah beberapa file ke antrean; antrean berjalan satu per satu dengan satu model.
- Hapus item dari antrean, jeda/lanjut di batas jendela pemrosesan, atau hentikan batch.
- ZIP berisi file WAV vokal dan instrumental residu untuk tiap sumber yang berhasil.
- Riwayat lokal hingga 12 aktivitas terakhir.
- Antarmuka responsif dengan warna netral/beige, estimasi ukuran, progress, dan pesan error.

## Batasan penting

- Pengujian inferensi ONNX aktual dan perilaku WebCodecs AAC bergantung browser/perangkat; harness Node/FFmpeg tidak membuktikan kompatibilitas Safari/iPhone.
- Tidak ada jaminan proses terus berjalan saat Safari masuk background, layar iPhone terkunci, atau sistem mengakhiri tab.
- Video replacement ditujukan untuk MP4/MOV dengan video H.264/HEVC dan input audio AAC/MP3. Format/kodek video lain hanya bisa dicoba untuk ekspor audio bila browser dapat membacanya.
- MP4 terfragmentasi tidak didukung untuk video replacement.
- Output video di atas 4 GB tidak didukung.
- Audio non-MP4/MOV dimuat utuh dan dibatasi ukuran/durasi: maksimum 40 MB dan sekitar 8 menit setelah decode. Untuk file lebih panjang, gunakan MP4/MOV dengan audio AAC/MP3.
- Batch menghasilkan dua file audio per sumber; batch tidak membuat video replacement untuk tiap file.
- ZIP klasik memiliki batas 4 GB dan tidak menggunakan kompresi.
- Track instrumental residu bukan stem terpisah yang dihasilkan langsung oleh model.

## Pasang di GitHub Pages

1. Ekstrak ZIP.
2. Unggah **isi folder proyek** langsung ke root repositori GitHub Pages (termasuk `index.html`, JS, `coi-serviceworker.js`, `zip.js`, dan folder `tests`).
3. Pilih Settings → Pages → branch `main`, folder `/ (root)`.
4. Buka situs lewat HTTPS di tab paling atas dan muat ulang.
5. Untuk WASM multi-thread, jangan buka di iframe. `?nocoi=1` mematikan isolasi.

Tidak ada Node/build yang harus dijalankan untuk deployment. Node.js dan FFmpeg hanya diperlukan jika ingin menjalankan harness QA.

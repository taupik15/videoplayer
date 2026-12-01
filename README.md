# VideoPlayer v9.0 — Vocal Remover

Aplikasi web statis untuk memisahkan vokal dari audio secara lokal di browser. Rilis v9.0 berfokus pada penyederhanaan UI: tema krem terang konsisten, tipografi lebih teratur, kontrol yang mudah disentuh, dan bagian sekunder yang dapat dilipat. Tidak ada fitur instrumental terpisah, remix, atau penggantian audio video.

## Antarmuka v9.0

- Tema krem terang dipertahankan pada mode terang maupun mode gelap sistem agar warna aplikasi konsisten.
- Hirarki judul, label, keterangan, jarak, tombol, panel, dan input dirapikan.
- Tampilan responsif untuk lebar layar ponsel, termasuk layar sempit.
- Antrean batch dan riwayat sesi menjadi panel lipat agar area utama lebih ringkas; seluruh kontrol tetap tersedia.
- Area pengaturan, hasil, ekspor, dan status proses menggunakan pola visual yang konsisten.
- Fokus keyboard, indikator status, dan preferensi reduced-motion tetap didukung.

## Fitur utama yang dipertahankan

- Model Spleeter, UVR MDX-Net 9482, dan Kim Vocal 2.
- Pilihan 1, 2, atau 3 WASM threads tetap tersedia pada semua perangkat. Jika browser tidak mendukung SharedArrayBuffer, runtime dapat memakai satu thread aktif dan menampilkan alasannya; pilihan pengguna tetap tersimpan.
- Panjang hasil per bagian: 30 detik, 1, 2, 5, 10, 15 menit, custom 0,5–15 menit, atau **Tanpa pecah**.
- Pilihan thread dan panjang bagian disimpan dan dipulihkan dari localStorage.
- Waktu pemrosesan aktual ditampilkan per berkas; batch menampilkan waktu setiap berkas dan total waktu batch.
- Inferensi tetap menggunakan jendela internal 15 detik. **Tanpa pecah** berarti satu hasil utuh, bukan memaksa model memproses seluruh audio sekaligus.
- Penyimpanan melalui OPFS, fallback IndexedDB, lalu fallback memori dengan batas.
- Preview, kontrol volume vokal, trim, fade in/out, ekspor WAV/MP3/AAC-M4A bila tersedia, antrean batch, pembatalan, dan ZIP vocal-only.
- MP4/MOV dapat digunakan sebagai sumber audio; aplikasi tidak membuat video keluaran.

## Kualitas dan batas pengujian

Tidak ada perubahan pada model, bobot, presisi inference, sample rate internal, formula pemisahan, worker pemrosesan, atau pipeline ekspor dibandingkan basis v8.0. Perubahan v9.0 adalah perubahan presentasi UI/UX. Tidak ada dasar untuk mengklaim peningkatan kualitas pemisahan tanpa inference ONNX dan evaluasi dengar pada dataset audio referensi. Spleeter 2-stem tetap memakai prediksi pembanding internal untuk memperkirakan mask vokal; tidak ada stem instrumental yang disimpan, diputar, atau diekspor.

Tes otomatis tidak mengunduh model dan tidak menjalankan inference ONNX dalam browser. Browser nyata, perilaku Safari iOS/Chrome Android, kuota OPFS/IndexedDB, WebCodecs, MP3 Worker, serta performa dan suhu perangkat tetap perlu diuji pada perangkat fisik. Lihat `QA-REPORT-v9.0.md`, `TESTING.md`, dan `IPHONE-MANUAL-QA.md`.

## Deploy GitHub Pages

1. Ekstrak ZIP rilis.
2. Unggah isi folder ke root repository GitHub Pages atau document root yang sesuai.
3. Pastikan `index.html`, `worker.js`, `dsp.js`, `exporter.js`, `encoder.js`, `zip.js`, dan `coi-serviceworker.js` berada pada lokasi relatif yang sama.
4. Buka URL HTTPS; jangan membuka HTML sebagai file lokal.
5. Multi-thread WASM memerlukan secure context, cross-origin isolation, dan SharedArrayBuffer.

Tidak perlu Node.js, npm, atau build untuk deploy. Node.js, FFmpeg, FFprobe, dan unzip hanya digunakan untuk QA pengembang.

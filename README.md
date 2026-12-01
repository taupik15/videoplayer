# VideoPlayer v8.0 — Vocal Remover

Aplikasi web statis untuk memisahkan vokal dari audio secara lokal di browser. Fokusnya hanya Vocal Remover; tidak ada fitur instrumental terpisah, remix, atau penggantian audio video.

## Fitur utama

- Keluarga model yang sudah tersedia tetap dipertahankan: Spleeter (varian yang terdaftar), UVR MDX-Net 9482, dan Kim Vocal 2.
- Pemilihan 1, 2, atau 3 WASM threads tetap tersedia pada semua perangkat. Jika halaman/browser tidak mendukung SharedArrayBuffer, runtime memakai satu thread aktif dan menampilkan alasan; pilihan pengguna tetap tersimpan.
- Pengaturan panjang hasil per bagian: 30 detik, 1, 2, 5, 10, 15 menit, custom 0,5–15 menit, atau **Tanpa pecah** untuk satu hasil WAV utuh.
- Pilihan thread dan panjang bagian disimpan di localStorage dan dipulihkan ketika halaman dibuka lagi.
- Waktu pemrosesan aktual ditampilkan per berkas. Batch menampilkan waktu setiap berkas dan total waktu batch.
- Proses audio menggunakan jendela inferensi internal 15 detik untuk mengendalikan puncak memori. Pilihan **Tanpa pecah** berarti satu hasil utuh, bukan memaksa model memproses seluruh audio sekaligus. UI menjelaskan hal ini secara eksplisit.
- Penyimpanan melalui OPFS, fallback IndexedDB, lalu fallback memori dengan batas.
- Pratinjau hingga 30 detik; kontrol volume vokal, trim, fade in/out; ekspor WAV, MP3, atau AAC/M4A bila didukung browser.
- Antrean beberapa berkas, jeda/lanjut, pembatalan, dan ZIP yang hanya berisi hasil vokal.
- MP4/MOV dapat digunakan sebagai sumber audio. Tidak ada pembuatan video keluaran.

## Kualitas dan model

Tidak ada perubahan pada model, bobot, presisi inference, sample rate internal, atau formula pemisahan dibandingkan basis v7.0. Perubahan v8.0 menjaga konfigurasi kualitas dan memperjelas pilihan thread/chunk; peningkatan kualitas subjektif belum dapat dinyatakan tanpa inference ONNX dan evaluasi dengar pada dataset audio referensi. Spleeter 2-stem tetap menggunakan prediksi pendamping secara internal untuk memperkirakan mask vokal; tidak ada stem instrumental yang disimpan, diputar, atau diekspor.

## Thread dan kompatibilitas

- 1/2/3 threads selalu terlihat dan pilihan pengguna dipertahankan.
- Multi-thread WASM memerlukan secure context, cross-origin isolation, dan SharedArrayBuffer. Bila syarat browser tidak terpenuhi, hanya runtime yang jatuh ke satu thread; model dan kualitas tidak berubah.
- Jumlah thread optimal bergantung CPU, temperatur, dan implementasi browser. Tiga threads tidak dijamin lebih cepat di setiap perangkat.

## Tanpa pecah dan memori

Mode **Tanpa pecah** menghasilkan satu bagian vokal utuh. Model tetap inferensi dalam jendela internal 15 detik agar penggunaan memori lebih terkendali dan batas model tetap benar. Satu hasil WAV utuh masih memerlukan buffer keluaran besar; aplikasi memberi konfirmasi tambahan untuk hasil besar. Jika RAM atau kuota penyimpanan tidak mencukupi, proses dapat gagal. Pilihan tidak akan otomatis diubah menjadi mode pecah.

## Format sumber dan keluaran

- MP4/MOV biasa dengan trek AAC (serta jalur MP3 yang dikenali parser) dapat dipakai sebagai sumber audio. Video tidak diubah dan tidak menjadi output video baru.
- Audio non-MP4 dibaca melalui `OfflineAudioContext`, lalu diproses pada 44,1 kHz. Batas ukuran/durasi tetap diberlakukan untuk menghindari decode berkas besar secara utuh di perangkat mobile.
- WAV berupa PCM stereo 16-bit; sample rate ekspor dapat dipilih. MP3 memakai encoder Worker. AAC/M4A hanya muncul bila WebCodecs AAC tersedia.

## Deploy GitHub Pages

1. Ekstrak ZIP rilis.
2. Unggah isi folder ke root repository GitHub Pages atau folder document root yang sesuai.
3. Pastikan `index.html`, `worker.js`, `dsp.js`, `exporter.js`, `encoder.js`, `zip.js`, dan `coi-serviceworker.js` berada pada lokasi relatif yang sama.
4. Buka URL HTTPS; jangan membuka HTML sebagai file lokal.
5. Untuk multi-thread WASM, service worker harus aktif dan halaman harus cross-origin isolated.

Tidak perlu Node.js, npm, atau proses build untuk deploy. Node.js, FFmpeg, FFprobe, dan unzip hanya digunakan untuk tes QA pengembang.

## Keterbatasan pengujian

Tes otomatis tidak mengunduh model dan tidak menjalankan inference ONNX di browser. Kualitas model belum diukur pada dataset audio pembanding. Siklus hidup Safari/iOS, performa Android/Chrome, kuota OPFS/IndexedDB nyata, WebCodecs, unduhan file, dan respons suhu perangkat perlu diuji pada perangkat fisik. Lihat `QA-REPORT-v8.0.md`, `TESTING.md`, dan `IPHONE-MANUAL-QA.md`.

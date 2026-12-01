# VideoPlayer v7.0 — Vocal Remover

Aplikasi web statis untuk memisahkan vokal dari audio menggunakan model ONNX yang berjalan lokal di browser. Fokus rilis v7.0 hanya pada hasil vokal; tidak ada fitur instrumental, remix, atau penggantian audio video.

## Yang tersedia

- Tiga keluarga model yang sudah ada tetap dipertahankan: Spleeter fp32/fp16/int8, UVR MDX-Net 9482, dan Kim Vocal 2.
- Pemrosesan audio per jendela untuk membatasi ukuran data yang sedang diproses.
- Hasil vokal per bagian, putar/unduh WAV per bagian, dan gabungkan menjadi satu WAV.
- Pratinjau hingga 30 detik memakai pengaturan ekspor saat ini.
- Ekspor vokal ke WAV, MP3, atau AAC/M4A jika WebCodecs `AudioEncoder` didukung browser.
- Volume vokal, potong awal/akhir, fade in/out, serta pemecahan ekspor menjadi beberapa file.
- Antrean beberapa sumber dan unduhan ZIP yang hanya berisi WAV vokal.
- Penyimpanan hasil melalui OPFS, fallback IndexedDB, lalu fallback memori dengan batas.
- Validasi SHA-256 dan ukuran model sebelum model dipindahkan ke Worker.
- Profil awal yang lebih ringan untuk ponsel: 1 menit per bagian dan 1 thread WASM.

## Model Spleeter dan istilah "instrumental"

Spleeter 2-stem memerlukan dua prediksi model internal (vokal dan pendamping/accompaniment) untuk membentuk mask vokal. Prediksi pendamping hanya digunakan di dalam perhitungan pemisahan. Aplikasi tidak menyimpan, menampilkan, memutar, atau mengekspor stem instrumental. Menghapus dependensi model internal tersebut justru akan mengubah algoritme pemisahan Spleeter.

UVR 9482 dan Kim Vocal 2 tetap menggunakan model MDX yang terdaftar. Tidak ada klaim bahwa model sudah diganti atau bahwa peningkatan kualitas subjektif telah terbukti secara objektif. Hasil tetap bergantung pada materi sumber dan model yang dipilih.

## Berkas masukan

- MP4/MOV biasa dengan trek AAC (dan jalur MP3 yang dikenali parser) dapat dipakai sebagai sumber audio. Video tidak diubah dan tidak akan menjadi output video baru.
- Audio non-MP4 dibaca melalui `OfflineAudioContext`, kemudian diproses pada 44,1 kHz.
- MP4/MOV terfragmentasi, kodek yang tidak didukung, atau berkas tanpa trek audio akan ditolak dengan pesan kesalahan.
- Untuk audio non-MP4, berkas harus cukup kecil untuk di-decode utuh. Batas saat ini: 24 MB dan 6 menit pada perangkat yang terdeteksi sebagai mobile; 40 MB dan 8 menit pada perangkat desktop.
- MP4/MOV AAC lebih sesuai untuk sumber panjang karena data audio dapat dibaca bertahap.

## Optimasi perangkat

| Pengaturan | Mobile | Desktop |
|---|---:|---:|
| Bagian awal | 1 menit | 2 menit |
| Thread awal | 1 | hingga 2 |
| Batas pilihan thread | 2 jika COI/SAB tersedia | 4 jika COI/SAB tersedia |
| Fallback penyimpanan di RAM | 48 MB | 128 MB |
| Batas file non-MP4 | 24 MB | 40 MB |
| Batas durasi non-MP4 | 6 menit | 8 menit |

Jumlah thread otomatis turun menjadi satu bila halaman tidak terisolasi lintas-origin atau `SharedArrayBuffer` tidak tersedia. Pengaturan bagian dapat diubah, tetapi bagian lebih panjang dapat meningkatkan puncak RAM.

### Penyimpanan lokal

Prioritas penyimpanan hasil adalah Origin Private File System (OPFS), lalu IndexedDB. Jika keduanya gagal, hasil dapat ditahan di memori dengan batas di atas. Pada fallback memori, jangan refresh atau menutup tab sebelum mengunduh hasil. Kuota browser dapat berbeda antarperangkat dan tidak dapat dijamin aplikasi.

## Format keluaran

- WAV: PCM stereo 16-bit. Sample rate dapat dipilih 44,1 kHz, 32 kHz, atau 22,05 kHz.
- MP3: menggunakan encoder Worker `encoder.js`; memerlukan pemuatan encoder eksternal saat digunakan pertama kali.
- AAC/M4A: hanya ditampilkan bila WebCodecs AAC tersedia di browser.
- Batch ZIP: satu WAV vokal untuk setiap sumber yang selesai. ZIP tidak berisi video dan tidak berisi instrumental.

## Menjalankan di GitHub Pages

1. Unduh dan ekstrak ZIP rilis.
2. Unggah isi folder aplikasi ke root repository GitHub Pages (atau folder publik yang menjadi document root).
3. Pastikan `index.html`, `worker.js`, `dsp.js`, `exporter.js`, `encoder.js`, `zip.js`, dan `coi-serviceworker.js` berada pada lokasi relatif yang sama.
4. Buka melalui URL HTTPS. Jangan membuka `index.html` sebagai file lokal.
5. Untuk penggunaan model/thread WASM yang lebih baik, izinkan service worker aktif dan buka ulang halaman setelah service worker mengaktifkan isolasi lintas-origin.

Tidak perlu Node.js, npm, atau proses build untuk memasang aplikasi statis. Node.js dan FFmpeg hanya diperlukan untuk menjalankan tes QA pengembang.

## Batasan yang perlu diketahui

- Model ONNX diunduh dari sumber model saat pengguna menekan **Siapkan model**. Model tidak disertakan di ZIP aplikasi.
- Model pertama kali dapat membutuhkan puluhan MB unduhan, dan model dapat menggunakan RAM besar selama inferensi.
- Safari/iOS dapat menangguhkan tab saat masuk background, layar terkunci, atau aplikasi berpindah. Biarkan tab terbuka sampai pemrosesan selesai.
- Pengunduhan banyak file dapat dibatasi browser; gunakan antrean ZIP untuk batch.
- File yang sedang diproses tidak dapat dipulihkan setelah refresh. Bagian yang sudah selesai tetap tersimpan sesuai dukungan storage browser.
- Peningkatan hasil dengar perlu dibandingkan pada kumpulan audio uji yang konsisten. Tes otomatis tidak dapat menggantikan penilaian pendengaran.

## QA

Jalankan:

```bash
node tests/self-test.js
```

Tes ini membutuhkan Node.js dan perintah FFmpeg, FFprobe, serta unzip. Lihat [TESTING.md](TESTING.md) dan laporan QA rilis untuk cakupan otomatis dan batasan pengujian perangkat.

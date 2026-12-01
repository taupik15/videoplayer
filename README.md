# VideoPlayer v10.1 — Vocal Remover

Aplikasi web statis untuk memisahkan vokal dari audio atau video secara lokal di browser. Hanya Vocal Remover: model **Spleeter**, **UVR 9482**, dan **Kim Vocal 2**. Tidak ada pemisahan instrumental, residual, atau remix. Hasil vokal dapat dimasukkan kembali ke video sumber yang kompatibel.

## Yang baru di v10.1 (ringkas)

- **Mode video dipulihkan**: preview video sumber, pemrosesan audio melalui mesin Vocal Remover v10, penggantian trek audio dengan vokal hasil, preview hasil, bitrate AAC, pilihan MP4/MOV, nama file, offset sinkronisasi, dan campuran audio asli opsional (default 0%). Video asli disalin tanpa encode ulang bila format dan struktur didukung.
- **Tetap vocal-only**: tidak ada stem instrumental, residual, atau menu remix.

- **Berhenti keras yang aman**: setelah sinyal berhenti lunak, Worker dihentikan paksa bila belum merespons dalam 2,5 detik. Model, thread, dan panjang segmen yang dipilih tidak diubah.
- **Lanjutkan dari bagian terakhir**: bagian yang sudah selesai tetap tersimpan; model dimuat ulang dari cache browser (diverifikasi SHA-256) tanpa unduhan baru bila cache masih ada. Hasilnya identik dengan proses tanpa henti.
- **Pembersihan Worker** saat gagal/dibatalkan: tensor ORT dilepas di jalur error, sesi model dilepas bila pemuatan gagal, Worker di-terminate setelah error.
- **Memori**: hasil ditulis bertahap per jendela 15 detik ke OPFS (mode Tanpa pecah tidak lagi menahan seluruh PCM 16-bit + salinan Blob); Gabung WAV memakai `Blob.slice` tanpa membaca seluruh data ke memori.
- **Perbaikan fallback decode**: konteks decode cadangan 48 kHz tidak lagi mono.
- **Diagnostik**: puncak amplitudo sebelum konversi PCM 16-bit dan jumlah sampel yang terpotong dilaporkan (tanpa limiter/normalisasi); panel *Diagnostik runtime* menampilkan thread diminta vs aktif, isolasi lintas-origin, memori (bila browser melaporkan), serta rata-rata/median RTF per konfigurasi.
- **UI**: input/select 16 px (mencegah zoom otomatis iOS), target sentuh 44 px, progress bar dengan `role="progressbar"`, label *segmen pemrosesan* vs *file unduhan* dibedakan, detail teknis model dalam panel lipat, wording riwayat aktivitas.

## Yang tidak berubah (disengaja)

Model, bobot, presisi, kompensasi (UVR 9482 = 1,035; Kim Vocal 2 = 1,009), overlap/batas chunk MDX, tanpa denoise, jendela inferensi 15 detik, pilihan 1/2/3 thread (thread ONNX intra-op, bukan tiga worker), format ekspor WAV/MP3/AAC-M4A, batch, ZIP, ekstraksi audio MP4/MOV, dan struktur video remux H.264/HEVC. Lihat `CHANGELOG-v10.0.md`, `CHANGELOG-v10.1.md`, `KNOWN-ISSUES.md`, dan `KNOWN-ISSUES-v10.1.md`.

## Deploy GitHub Pages

1. Ekstrak ZIP rilis.
2. Unggah isi folder ke root repository GitHub Pages.
3. Pastikan `index.html`, `worker.js`, `dsp.js`, `exporter.js`, `mp4mux.js`, `encoder.js`, `zip.js`, dan `coi-serviceworker.js` berada di lokasi relatif yang sama.
4. Buka lewat HTTPS (bukan file lokal). Multi-thread WASM memerlukan secure context, cross-origin isolation, dan SharedArrayBuffer.

Tidak perlu Node.js, npm, atau build. Tes pengembang: `node tests/self-test.js` (lihat `TESTING.md`).

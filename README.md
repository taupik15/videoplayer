# VideoPlayer v10.24.3 — Vocal Remover + Petik Downloader

Static browser application for GitHub Pages (no Node.js, no build step). It provides two top-level pages in one repository: the VideoPlayer Vocal Remover at the repository root and the Petik Website v3.17.3 under `petik/`. They remain separate pages, not an iframe and not merged application code.

## Highlights (v10.24.3 · ASSET_V 1077)

- **Petik Gallery Quality Filtering & Localization (`v10.24.3`)**:
  - Gallery format and resolution pickers in `petik/` now dynamically filter options based on selected item capabilities and server `mediaOutputOptions` (`petik/assets/petik-app-v3_16.js?v=3.17.3`).
  - Localized preview toggle (`Tampilkan pratinjau` / `Sembunyikan pratinjau`) and synced companion metadata (`petik/VERSION.txt` → `v3.17.3`).
- **Vocal Remover UX Polish & Accessibility (`v10.24.3`)**:
  - `Ekstrak Audio` button (`#petikImport`) automatically updates to `Ekstrak Ulang Audio` after audio extraction succeeds for the active link, and resets when the URL changes or clears.
  - Sticky bottom action bar (`#actionBar`) follows the active source tab when no source is loaded (`File Lokal` → `Pilih berkas`, `Dari Tautan` → `Periksa link`, `Batch` → `Tambah file`).
  - User presets now save and restore `kimMobileMode` (backwards-compatible with older presets).
  - Added `role="button"` and descriptive `aria-label` attributes to the 4-step `#steps` indicator for screen-reader accessibility.
- **Full Offline MP3 Export (`v10.24.3`)**:
  - Added `lib/lame.min.js` (`lamejs@1.2.1`) to `PRECACHE_STATIC` in `coi-serviceworker.js` so MP3 export works 100% offline even on first offline launch (COOP/COEP headers and `/petik/` exclusion remain untouched).
  - Non-intrusive PWA update notification banner (`#pwaUpdateBar`) prevents unexpected mid-job reloads.
- **Expanded Platform Support & Complete UI/UX Redesign (`v10.24.0`–`v10.24.2`)**:
  - First-class support for Twitch, Bluesky, Bilibili, Streamable, `lnkd.in`, and generic web fallback, plus per-platform quality memory (`petik.platformPrefs`).
  - Unified `Vocal · Petik · Panduan · Pengaturan` navigation (responsive down to `<=440px` iPhone screens), separated model-readiness vs audio-processing status panels, 4-group Performance & Diagnostics, 5-group Settings, and unified Light Cream / Beige / Brown visual system.
- **Protected DSP, Spleeter, Worker, & WebGPU Engine (Unchanged)**:
  - All DSP/model/worker/encoder core files (`dsp.js`, `worker.js`, `dsp-worker.js`, `dsp-pool.js`, `pipeline.js`, `spleeter-stages.js`, `exporter.js`, `encoder.js`, `mp4mux.js`, `vp9webm.js`, `zip.js`, `models/*`, `ort/*`) remain 100% byte-identical to the `v10.23.7` baseline.
  - Models: **Spleeter** (`fp32` / `fp16`), **UVR 9482** (`fp32` / `fp16`), **UVR 9703 fp16**, and **Kim Vocal 2** (`fp32` / `fp16`), all SHA-256 verified with unmodified FP32 input/output precision.

## Repository layout

```text
videoplayer/
  index.html                 # Vocal Remover, COEP enabled (ASSET_V 1077)
  VERSION.txt                # VideoPlayer 10.24.3
  coi-serviceworker.js       # COEP/COOP + offline cache incl. lib/lame.min.js (excludes /petik/)
  worker.js / dsp.js / dsp-worker.js / dsp-pool.js / pipeline.js / spleeter-stages.js
  exporter.js / encoder.js / mp4mux.js / vp9webm.js / zip.js
  petik.js / mobile.js / convenience.js / firstproc.js / theme.js
  lib/
    lame.min.js              # Local lamejs@1.2.1 precached for offline MP3 export
  models/                    # Local FP16 ONNX models (UVR 9482, UVR 9703, Kim Vocal 2)
  ort/                       # Local ONNX Runtime Web WASM & WebGPU bundles
  icons/                     # VideoPlayer PWA icons
  petik/                     # Standalone Petik Website (v3.17.3)
    VERSION.txt
    index.html
    favicon.svg
    manifest.webmanifest
    assets/
    icons/
```

## Navigation

- Vocal Remover: `https://taupik15.github.io/videoplayer/`
- Petik Downloader: `https://taupik15.github.io/videoplayer/petik/`
- From Petik, tap `Vocal Remover` to return to the main page.
- Petik remains excluded from COEP isolation by `coi-serviceworker.js`.

## Vocal Remover capabilities

- Models: Spleeter (`fp32` / `fp16`), UVR 9482 (`fp32` / `fp16`), UVR 9703 `fp16`, and Kim Vocal 2 (`fp32` / `fp16`) — exact SHA-256 verified weights.
- Threads: `1–3` on mobile (up to 4 on mobile Kim WASM mode), up to `Math.min(8, hardwareConcurrency)` on desktop (subject to `SharedArrayBuffer` / COEP availability).
- WebGPU acceleration enabled by default when supported, with automatic WASM fallback and persistent DSP worker pool.
- Chunking, Stop/Resume, Batch ZIP export, A/B comparison, File Manager, audio/video previews, and offline WAV/MP3/M4A/MP4/MOV/WebM export.
- Linked-video workflow extracts audio first and defers full video download until requested.

## Deploy from iPhone / GitHub Pages

1. Extract the release ZIP (Full or Patch).
2. Upload the contents into the root of `taupik15/videoplayer` (keeping `lib/`, `petik/`, `models/`, and `ort/` at the repo root).
3. After GitHub Pages publishes, open `https://taupik15.github.io/videoplayer/` once — tap **Muat ulang** on the update banner if prompted so `coi-serviceworker.js?v=1077` activates cleanly.

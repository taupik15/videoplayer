# VideoPlayer v10.24.1 — Vocal Remover + Petik Downloader

Static browser application for GitHub Pages (no Node.js, no build step). It provides two top-level pages in one repository: the VideoPlayer Vocal Remover at the repository root and the Petik Website v3.17.2 under `petik/`. They remain separate pages, not an iframe and not merged application code.

## Highlights (v10.24.1 · ASSET_V 1075)

- **Expanded Platform Support & Per-Platform Memory (`v10.24.1`)**:
  - Added first-class support for **Twitch**, **Bluesky**, **Bilibili**, and **Streamable** (plus `lnkd.in` & generic web fallback) in both Vocal Remover's *Dari Tautan* (`petik.js`) and Petik Downloader (`petik/assets/petik-app-v3_16.js?v=3.17.2`).
  - Petik now remembers preferred Video/Audio mode and quality per platform (`petik.platformPrefs`) automatically when switching links.
- **Complete UI/UX Redesign (Roadmap Tahap 1–10, Zero Performance/Quality Loss)**:
  - **4-Menu Navigation & 4-Step Flow**: Unified `Vocal · Petik · Panduan · Pengaturan` navigation, clickable 4-step progress bar (`Sumber → Pengaturan → Proses → Hasil & Ekspor`), separated model-readiness vs audio-processing status panels, and smart sticky action bar.
  - **Presets & Model Summary**: Create, edit (`updatePresetById`), rename with conflict detection, and delete presets cleanly; live model readiness badges (cached / active / error).
  - **4-Group Performance & Diagnostics + 5-Group Settings**: Structured Performance groups (Backend/GPU, DSP–GPU Pipeline, CPU Threads & Segments, Manual Session Control), explicit experimental `Paksa WebGPU` option for Kim Vocal 2 on mobile (default remains safe WASM), structured Model Detail grid, session error history in Diagnostics, **Cek koneksi** button for custom YouTube/Cobalt servers, and Settings shortcut to Performance.
  - **Result, A/B Player, and Export**: Clear `Hasil Vokal` vs `Audio Asli` vs `Preview Ekspor · 30 dtk` badges (no instrumental output), segmented A/B switcher, 2-column responsive audio/video export panels.
  - **Petik Redesign**: Unified Light Cream / Beige / Brown visual system across `petik/index.html` and `petik/assets/petik-v3_7.css` (`?v=3.17.1`), 44px touch targets, safe-area iOS insets, skip-link, and `role="status"` live regions without altering Petik extraction/download logic.
- **Offline MP3 Bundle & PWA Update Banner**:
  - Bundled `lib/lame.min.js` (`lamejs@1.2.1`) locally so MP3 export works 100% offline without CDN dependency (loaded automatically by `encoder.js` before CDN fallback).
  - Added non-intrusive PWA update notification banner (`#pwaUpdateBar`) when a new Service Worker version is ready, preventing unexpected mid-job reloads.
- **Protected DSP, Spleeter, Worker, & WebGPU Engine (Unchanged)**:
  - All 23 protected core files (`dsp.js`, `worker.js`, `dsp-worker.js`, `dsp-pool.js`, `pipeline.js`, `spleeter-stages.js`, `coi-serviceworker.js`, `exporter.js`, `encoder.js`, `mp4mux.js`, `vp9webm.js`, `zip.js`, `models/*`, `ort/*`) remain 100% byte-identical to the `v10.23.7` baseline.
  - Models: **Spleeter** (`fp32` / `fp16`), **UVR 9482** (`fp32` / `fp16`), **UVR 9703 fp16**, and **Kim Vocal 2** (`fp32` / `fp16`), all SHA-256 verified with unmodified FP32 input/output precision.

## Repository layout

```text
videoplayer/
  index.html                 # Vocal Remover, COEP enabled (ASSET_V 1074)
  VERSION.txt                # VideoPlayer 10.24.0
  coi-serviceworker.js       # COEP/COOP + offline cache (excludes /petik/)
  worker.js / dsp.js / dsp-worker.js / dsp-pool.js / pipeline.js / spleeter-stages.js
  exporter.js / encoder.js / mp4mux.js / vp9webm.js / zip.js
  petik.js / mobile.js / convenience.js / firstproc.js / theme.js
  lib/
    lame.min.js              # Local lamejs@1.2.1 for offline MP3 export
  models/                    # Local FP16 ONNX models (UVR 9482, UVR 9703, Kim Vocal 2)
  ort/                       # Local ONNX Runtime Web WASM & WebGPU bundles
  icons/                     # VideoPlayer PWA icons
  petik/                     # Standalone Petik Website (v3.17.1 CSS)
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
3. After GitHub Pages publishes, open `https://taupik15.github.io/videoplayer/` once — tap **Muat ulang** on the update banner if prompted so `coi-serviceworker.js?v=1074` activates cleanly.

# VideoPlayer v10.24.8 — Vocal Remover + Petik Downloader

Static browser application for GitHub Pages (no Node.js, no build step). It provides two top-level pages in one repository: the VideoPlayer Vocal Remover at the repository root and the Petik Website v3.17.6 under `petik/`. They remain separate pages, not an iframe and not merged application code.

## Highlights (v10.24.8 · ASSET_V 1082)

- **3-State FFmpeg Capability Gate & Auto-Health Refresh (`v10.24.8` / Petik `v3.17.6`)**:
  - Distinguished server FFmpeg capability into `'available'`, `'unavailable'`, and `'unknown'`. When `'unknown'`, Petik safely restricts format/bitrate pickers to `Format asli` / `Tertinggi` while automatically fetching `/health` in the background and refreshing the open dialog as soon as capabilities are verified.
  - Added explicit per-item resolution cap note when Gallery selection contains mixed resolutions.
- **Preview Audio Safety & Efficiency (`v10.24.8`)**:
  - Fixed potential dual-audio playback when `Unduh Video` completes while the docked remote preview is playing (`returnRemotePreviewToTop(false)` now pauses `#petikPreviewVideo`).
  - Skipped hidden `#remotePlaybackControls` DOM updates during `timeupdate`, and updated `#vinfo` copy to reflect native video preview docking.
- **Petik Audio Bitrate Filtering, Batch CTA Fix & Smooth Vocal Preview Sync (`v10.24.5`–`v10.24.7`)**:
  - Single-audio bitrate filtering (`audioBitrateKbps`), visible `#batchFilesBtn` CTA observer, stutter-free iPhone/Safari vocal preview sync, native `<video controls>` docking, single-piece long video `Hasil Vokal` support, and unified segmented `Audio Asli | Hasil Vokal` buttons.
- **Protected DSP, Spleeter, Worker, & WebGPU Engine (Unchanged)**:
  - All DSP/model/worker/encoder core files (`dsp.js`, `worker.js`, `dsp-worker.js`, `dsp-pool.js`, `pipeline.js`, `spleeter-stages.js`, `exporter.js`, `encoder.js`, `mp4mux.js`, `vp9webm.js`, `zip.js`, `models/*`, `ort/*`) remain 100% byte-identical to the `v10.23.7` baseline.
  - Models: **Spleeter** (`fp32` / `fp16`), **UVR 9482** (`fp32` / `fp16`), **UVR 9703 fp16**, and **Kim Vocal 2** (`fp32` / `fp16`), all SHA-256 verified with unmodified FP32 input/output precision.

## Repository layout

```text
videoplayer/
  index.html                 # Vocal Remover, COEP enabled (ASSET_V 1082)
  VERSION.txt                # VideoPlayer 10.24.8
  coi-serviceworker.js       # COEP/COOP + offline cache incl. lib/lame.min.js (excludes /petik/)
  worker.js / dsp.js / dsp-worker.js / dsp-pool.js / pipeline.js / spleeter-stages.js
  exporter.js / encoder.js / mp4mux.js / vp9webm.js / zip.js
  petik.js / mobile.js / convenience.js / firstproc.js / theme.js
  lib/
    lame.min.js              # Local lamejs@1.2.1 precached for offline MP3 export
  models/                    # Local FP16 ONNX models (UVR 9482, UVR 9703, Kim Vocal 2)
  ort/                       # Local ONNX Runtime Web WASM & WebGPU bundles
  icons/                     # VideoPlayer PWA icons
  petik/                     # Standalone Petik Website (v3.17.6)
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
3. After GitHub Pages publishes, open `https://taupik15.github.io/videoplayer/` once — tap **Muat ulang** on the update banner if prompted so `coi-serviceworker.js?v=1082` activates cleanly.

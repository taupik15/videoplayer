# VideoPlayer v10.23.7 — Vocal Remover + Petik Downloader

Static browser application for GitHub Pages. It provides two top-level pages in one repository: the VideoPlayer Vocal Remover at the repository root and the Petik Website v3.17.0 under `petik/`. They are separate pages, not an iframe and not merged application code.

## Highlights (v10.23.7 · ASSET_V 1070)

- **Model & WebGPU Optimization (Zero Quality Loss)**:
  - Models: **Spleeter** (`fp32` / `fp16`), **UVR 9482** (`fp32` / `fp16`), **UVR 9703 fp16**, and **Kim Vocal 2** (`fp32` / `fp16`), all SHA-256 verified with unmodified FP32 input/output precision.
  - WebGPU enabled by default when supported, with automatic WASM fallback, zero-copy `takeTensorFloat32()` output extraction, MDX `NHWC` layout preference, mobile pipeline yield pacing, and automatic mobile WASM guard for Kim Vocal 2 to prevent Safari Jetsam tab reloads.
  - Specialized Radix-3 & Radix-5 FFT butterflies and Stereo Real-FFT packing (`dsp.js`), cutting STFT/ISTFT FFT invocations in half with float32-identical output (`~1e-7`).
  - Sequential multi-part model loading (`loadBegin` → `loadPart` → `loadCommit`) for Spleeter to reduce peak mobile/iOS Safari RAM, plus persistent DSP Worker pool and WebGPU shader warmup.
- **Public Release Polish & Reliability Hardening (`v1070`)**:
  - Humanized Petik & Cobalt error messages with word-boundary truncation (eliminating mid-word cuts and duplicate `Cobalt N:` prefixes), circular Cobalt endpoint fallback, and non-destructive URL input handling.
  - Fixed UVR 25s GPU timeout WASM auto-fallback, A/B compare state sync after 30s export preview, Resume `peakStats` accuracy, unattended Batch modal blocking, `lastBatchZip` RAM release, AAC exporter flush/close error masking, and ZIP duplicate filename deduplication.
  - Cleaned all public Indonesian copy across Vocal Remover and `/petik/`, updated Panduan & model notes, and synchronized `coi-serviceworker.js?v=1070` caching.

## Repository layout

```text
videoplayer/
  index.html                 # Vocal Remover, COEP enabled (ASSET_V 1070)
  coi-serviceworker.js       # COEP/COOP + offline cache (excludes /petik/)
  worker.js / dsp.js / dsp-worker.js / dsp-pool.js / pipeline.js / spleeter-stages.js
  exporter.js / encoder.js / mp4mux.js / vp9webm.js / zip.js
  petik.js / mobile.js / convenience.js / firstproc.js / theme.js
  models/                    # Local FP16 ONNX models (UVR 9482, UVR 9703, Kim Vocal 2)
  ort/                       # Local ONNX Runtime Web WASM & WebGPU bundles
  icons/                     # VideoPlayer PWA icons
  petik/                     # Standalone Petik Website v3.17.0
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
- Petik opens in a separate tab so COEP isolation remains intact on the Vocal Remover page and in-memory processing state is preserved.

## Vocal Remover capabilities

- Models: Spleeter (`fp32` / `fp16`), UVR 9482 (`fp32` / `fp16`), UVR 9703 `fp16`, and Kim Vocal 2 (`fp32` / `fp16`) — exact SHA-256 verified weights.
- Threads: `1–3` on mobile (up to 4 on mobile Kim WASM mode), up to `Math.min(8, hardwareConcurrency)` on desktop (subject to `SharedArrayBuffer` / COEP availability).
- WebGPU acceleration enabled by default when supported, with automatic WASM fallback and persistent DSP worker pool.
- Chunking, Stop/Resume, Batch ZIP export, A/B comparison, File Manager, audio/video previews, and WAV/MP3/M4A/MP4/MOV/WebM export.
- Linked-video workflow extracts audio first and defers full video download until requested.

## Deploy from iPhone / GitHub Pages

1. Extract the release ZIP (Full or Patch).
2. Upload the contents into the root of `taupik15/videoplayer` (keeping `petik/`, `models/`, and `ort/` at the repo root).
3. After GitHub Pages publishes, open `https://taupik15.github.io/videoplayer/` once so the browser updates `coi-serviceworker.js?v=1070`.

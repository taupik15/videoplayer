# VideoPlayer v10.23.7 — Vocal Remover + Petik Downloader

Static browser application for GitHub Pages. It provides two top-level pages in one repository: the VideoPlayer Vocal Remover at the repository root and the Petik Website v3.17.0 under `petik/`. They are separate pages, not an iframe and not merged application code.

## Highlights (v10.23.7 · ASSET_V 1055)

- **Model & DSP Optimization (Zero Quality Loss)**:
  - ONNX Runtime configured with `graphOptimizationLevel: "all"` (automatic fallback to `"basic"`), `enableMemPattern: true`, and `enableCpuMemArena: !isMobile`.
  - Specialized Radix-3 & Radix-5 FFT butterflies and Stereo Real-FFT packing (`dsp.js`), cutting STFT/ISTFT FFT invocations in half and accelerating Kim Vocal 2 DSP by ~4× and UVR 9482 by ~2.7× with float32-identical output (`~1e-7`).
  - Sequential multi-part model loading (`loadBegin` → `loadPart` → `loadCommit`) for Spleeter to reduce peak mobile/iOS Safari RAM by ~25–35%, plus worker reuse on model switch and WebGPU shader warmup for both Spleeter and MDX/UVR.
  - Full ONNX input/output tensor disposal, serialized worker message queue, race-free cancel sequencing, and mobile Spleeter pipeline depth cap (`depth = 2`).
- **Stability, Security & Muxer Hardening**:
  - Fixed Anti-Clip button crash, Batch ZIP OPFS use-after-delete, A/B Compare for MP3/WAV/FLAC, FLAC drag-and-drop/paste, Cobalt video fallback mode, and Wake Lock / `playRec` race conditions.
  - Hardened `mp4mux.js`, `vp9webm.js` (keyframe-only Cues + box bounds checks), `exporter.js` (32-bit RIFF/MP4 overflow guards, `mp3Sink.abort`, `aacSink` `AudioData.close()`), and `zip.js` (entry name sanitization + classic ZIP limits).
  - Hardened Petik URL safety (blocking non-HTTP(S)/`javascript:` URLs and bracketed IPv6 `[::1]`/private hosts) and removed unused legacy `petik-app-v3_7.js`.
  - Enhanced Media Session lock-screen controls (`playbackState` + `setPositionState`) and synchronized `coi-serviceworker.js?v=1055` caching.

## Repository layout

```text
videoplayer/
  index.html                 # Vocal Remover, COEP enabled (ASSET_V 1055)
  coi-serviceworker.js       # COEP/COOP + offline cache (excludes /petik/)
  worker.js / dsp.js / dsp-worker.js / dsp-pool.js / pipeline.js / spleeter-stages.js
  exporter.js / encoder.js / mp4mux.js / vp9webm.js / zip.js
  petik.js / mobile.js / convenience.js / firstproc.js / theme.js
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

- Models: Spleeter, UVR 9482, and Kim Vocal 2 (exact SHA-256 verified weights, unmodified FP32 precision).
- Threads: `1–3` on mobile, up to `Math.min(8, hardwareConcurrency)` on desktop (subject to `SharedArrayBuffer` / COEP availability).
- Optional WebGPU acceleration with automatic WASM fallback and persistent DSP worker pool.
- Chunking, Stop/Resume, Batch ZIP export, A/B comparison, File Manager, audio/video previews, and WAV/MP3/M4A/MP4/MOV/WebM export.
- Linked-video workflow extracts audio first and defers full video download until requested.

## Deploy from iPhone / GitHub Pages

1. Extract the release ZIP (Full or Patch).
2. Upload the contents into the root of `taupik15/videoplayer` (keeping `petik/` and `ort/` at the repo root).
3. After GitHub Pages publishes, open `https://taupik15.github.io/videoplayer/` once so the browser updates `coi-serviceworker.js?v=1055`.

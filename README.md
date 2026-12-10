# VideoPlayer v12.0.2 — Vocal Studio + Petik Downloader

> **Current shell release: VideoPlayer v12.0.2 (ASSET_V 1202).** The legacy Video Translator workspace, navigation, lazy loader, and remote runtime cache have been disconnected. Vocal Studio, Media Library, and the standalone Petik Downloader remain available. The `video-translator/` source folder is intentionally left in the repository archive for manual deletion.

Static browser application for GitHub Pages (no Node.js, no build step). It provides two top-level pages in one repository: the VideoPlayer Vocal Remover at the repository root and the Petik Website v3.17.10 under `petik/`. They remain separate pages, not an iframe and not merged application code.

## Historical Highlights (v10.24.12 · ASSET_V 1086)

- **Accurate Server Errors & Faster FLAC Downloads (`v10.24.12` / Petik `v3.17.10`)**:
  - Petik Downloader (`petik-app-v3_16.js`) no longer retries definitive size/conversion errors twice or falls back to Cobalt (which previously hid Petik's real error behind Cobalt's `"anti-bot"` message).
  - Companion backend (`Petik Universal API v1.33.9`) uses fast lossless `-compression_level 0` for FLAC transcodes on Render Free's 0.1 vCPU, raises `YOUTUBE_MAX_AUDIO_MB` default to `650 MB`, and reports exact converted MB vs server limit.
  - Synced `petik/VERSION.txt` to `v3.17.10 (API companion v1.33.9)`.
- **Long-Video Audio Extraction & Clearer Errors (`v10.24.11` / Petik `v3.17.9`)**:
  - Raised Vocal Remover `Ekstrak Audio` safe browser limit from `96 MB` to `250 MB` (`index.html` & `petik.js`) to support 2–3 hour YouTube/web audio tracks smoothly.
  - Preserved specific Cloudflare 403 messages from the API in Petik Downloader (`petik-app-v3_16.js`).
- **Improved Generic Web & Embedded Video Preview in Petik (`v10.24.10` / Petik `v3.17.8`)**:
  - For `platform = "web"`, Petik Downloader prefers Petik's Referer-aware `/api/preview` proxy before direct CDN URLs, supports Safari native HLS (`previewHlsUrl`) previews, and skips unnecessary Cobalt preview probes.
- **Generic Web URL Support in Petik Downloader (`v10.24.9` / Petik `v3.17.7`)**:
  - Petik Downloader (`petik/`) accepts public non-DRM web URLs outside the built-in 20-platform list via `platform = "web"` routed directly to `Petik Universal API`.
- **3-State FFmpeg Capability Gate & Preview Audio Safety (`v10.24.8`)**:
  - Distinguished server FFmpeg capability into `'available'`, `'unavailable'`, and `'unknown'`, restricting to safe options while auto-refreshing `/health`.
  - Fixed potential dual-audio playback when `Unduh Video` completes while the docked remote preview is playing, and skipped hidden playback control updates.
- **Petik Audio Bitrate Filtering, Batch CTA Fix & Smooth Vocal Preview Sync (`v10.24.5`–`v10.24.7`)**:
  - Single-audio bitrate filtering (`audioBitrateKbps`), visible `#batchFilesBtn` CTA observer, stutter-free iPhone/Safari vocal preview sync, native `<video controls>` docking, single-piece long video `Hasil Vokal` support, and unified segmented `Audio Asli | Hasil Vokal` buttons.
- **Protected DSP, Spleeter, Worker, & WebGPU Engine (Unchanged)**:
  - All DSP/model/worker/encoder core files (`dsp.js`, `worker.js`, `dsp-worker.js`, `dsp-pool.js`, `pipeline.js`, `spleeter-stages.js`, `exporter.js`, `encoder.js`, `mp4mux.js`, `vp9webm.js`, `zip.js`, `models/*`, `ort/*`) remain 100% byte-identical to the `v10.23.7` baseline.
  - Models: **Spleeter** (`fp32` / `fp16`), **UVR 9482** (`fp32` / `fp16`), **UVR 9703 fp16**, and **Kim Vocal 2** (`fp32` / `fp16`), all SHA-256 verified with unmodified FP32 input/output precision.

## Repository layout

```text
videoplayer/
  index.html                 # Vocal Studio, COEP enabled (ASSET_V 1202)
  VERSION.txt                # VideoPlayer 12.0.2
  coi-serviceworker.js       # COEP/COOP + offline cache incl. lib/lame.min.js (excludes /petik/)
  worker.js / dsp.js / dsp-worker.js / dsp-pool.js / pipeline.js / spleeter-stages.js
  exporter.js / encoder.js / mp4mux.js / vp9webm.js / zip.js
  petik.js / mobile.js / convenience.js / firstproc.js / theme.js
  lib/
    lame.min.js              # Local lamejs@1.2.1 precached for offline MP3 export
  models/                    # Local FP16 ONNX models (UVR 9482, UVR 9703, Kim Vocal 2)
  ort/                       # Local ONNX Runtime Web WASM & WebGPU bundles
  icons/                     # VideoPlayer PWA icons
  petik/                     # Standalone Petik Website (v3.17.10)
  video-translator/          # Legacy files; no longer loaded and safe to delete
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
3. After GitHub Pages publishes, open `https://taupik15.github.io/videoplayer/` once — tap **Muat ulang** on the update banner if prompted so `coi-serviceworker.js?v=1202` activates cleanly.

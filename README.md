# VideoPlayer v10.24.6 — Vocal Remover + Petik Downloader

Static browser application for GitHub Pages (no Node.js, no build step). It provides two top-level pages in one repository: the VideoPlayer Vocal Remover at the repository root and the Petik Website v3.17.4 under `petik/`. They remain separate pages, not an iframe and not merged application code.

## Highlights (v10.24.6 · ASSET_V 1080)

- **Smooth Vocal Preview Audio Sync on iPhone/Safari (`v10.24.6`)**:
  - Fixed stuttering (*patah-patah*) when playing **Hasil Vokal** on long remote video previews by preventing `timeupdate` seek-loops (`audio.seeking` guard, `1200 ms` drift-correction cooldown, `0.55 s` soft drift threshold, `waiting`/`playing` sync, and eliminating double `play()`/`currentTime` resets on click).
- **Unified Native Video Preview & Segmented Audio Switcher (`v10.24.5`)**:
  - Lower video preview before `Unduh Video` now docks the native `<video controls>` player from the top preview (0 extra download, 0 canvas redraw loop, native iOS controls/PiP/fullscreen, with 1-tap toggle to move preview back to top or down).
  - Long single-piece vocal results (20+ min on iPhone/Safari) reuse the single IndexedDB Blob directly (0 MB extra RAM copy), unlocking **Hasil Vokal** preview immediately.
  - Unified segmented **Audio Asli | Hasil Vokal** buttons in all video preview modes (before and after `Unduh Video`, as well as local video), replacing the old `<select>` dropdown.
- **Petik Capability Filtering & Gallery ID Consistency (`v10.24.4` / Petik `v3.17.4`)**:
  - Petik caches server `/health` capabilities (`mediaOutputOptions` & `ffmpegAvailable`) and applies them to both **Gallery** (`openGallerySettings`) and **single-video/audio** (`openSaveDialog`) format pickers, while always preserving safe `original`/`max`/`best` defaults.
  - Unified Gallery media ID fallback (`mediaItemId`) across `renderGallery`, selection counts, and `openGallerySettings` so items without explicit numeric `id` stay consistent.
- **Sticky Action Bar & Offline MP3 Cache Diagnostics (`v10.24.4`)**:
  - Extended `hideDuplicateCta` in `index.html` to also avoid duplicate CTAs on **Dari Tautan** (`#petikInspect`/`#petikImport`) and **Batch** (`#batchFiles`) tabs when those controls are already visible on screen.
  - Diagnostics now verifies `caches.match("lib/lame.min.js")` and reports whether the local MP3 encoder is cached for offline use.
- **Vocal Remover UX Polish, Accessibility & Full Offline MP3 (`v10.24.3`)**:
  - `Ekstrak Audio` switches to `Ekstrak Ulang Audio` after active link extraction succeeds; sticky action bar follows active source tab; presets save/restore `kimMobileMode`; `#steps` includes `role="button"` + `aria-label`; `lib/lame.min.js` is precached in `coi-serviceworker.js` (COOP/COEP headers and `/petik/` exclusion untouched).
- **Expanded Platform Support & Complete UI/UX Redesign (`v10.24.0`–`v10.24.2`)**:
  - First-class support for Twitch, Bluesky, Bilibili, Streamable, `lnkd.in`, and generic web fallback, plus per-platform quality memory (`petik.platformPrefs`).
  - Unified `Vocal · Petik · Panduan · Pengaturan` navigation (responsive down to `<=440px` iPhone screens), separated model-readiness vs audio-processing status panels, 4-group Performance & Diagnostics, 5-group Settings, and unified Light Cream / Beige / Brown visual system.
- **Protected DSP, Spleeter, Worker, & WebGPU Engine (Unchanged)**:
  - All DSP/model/worker/encoder core files (`dsp.js`, `worker.js`, `dsp-worker.js`, `dsp-pool.js`, `pipeline.js`, `spleeter-stages.js`, `exporter.js`, `encoder.js`, `mp4mux.js`, `vp9webm.js`, `zip.js`, `models/*`, `ort/*`) remain 100% byte-identical to the `v10.23.7` baseline.
  - Models: **Spleeter** (`fp32` / `fp16`), **UVR 9482** (`fp32` / `fp16`), **UVR 9703 fp16**, and **Kim Vocal 2** (`fp32` / `fp16`), all SHA-256 verified with unmodified FP32 input/output precision.

## Repository layout

```text
videoplayer/
  index.html                 # Vocal Remover, COEP enabled (ASSET_V 1080)
  VERSION.txt                # VideoPlayer 10.24.6
  coi-serviceworker.js       # COEP/COOP + offline cache incl. lib/lame.min.js (excludes /petik/)
  worker.js / dsp.js / dsp-worker.js / dsp-pool.js / pipeline.js / spleeter-stages.js
  exporter.js / encoder.js / mp4mux.js / vp9webm.js / zip.js
  petik.js / mobile.js / convenience.js / firstproc.js / theme.js
  lib/
    lame.min.js              # Local lamejs@1.2.1 precached for offline MP3 export
  models/                    # Local FP16 ONNX models (UVR 9482, UVR 9703, Kim Vocal 2)
  ort/                       # Local ONNX Runtime Web WASM & WebGPU bundles
  icons/                     # VideoPlayer PWA icons
  petik/                     # Standalone Petik Website (v3.17.4)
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
3. After GitHub Pages publishes, open `https://taupik15.github.io/videoplayer/` once — tap **Muat ulang** on the update banner if prompted so `coi-serviceworker.js?v=1080` activates cleanly.

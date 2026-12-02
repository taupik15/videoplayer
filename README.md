# VideoPlayer v10.10.0 — Vocal Remover + Petik Downloader

Static browser application for GitHub Pages. It provides two top-level pages in one repository: the original VideoPlayer Vocal Remover at the repository root and the original Petik Website v3.17.0 under `petik/`. They are separate pages, not an iframe and not merged application code.

## What changed in v10.10.0

- Removed the Petik iframe wrapper. The VideoPlayer navigation now links directly to `./petik/`.
- Added a `Vocal Remover` return link to Petik's own page.
- Copied the complete Petik Website v3.17.0 package into `petik/`, preserving its HTML, CSS, JavaScript, icons, and manifest.
- Retained the original Petik page's relative paths and manifest scope (`./`), so its resources and PWA scope stay under `/videoplayer/petik/`.
- Updated `coi-serviceworker.js` so every URL under the Petik subdirectory passes through unchanged without injected COEP, COOP, or CORP headers.
- Kept COEP isolation on the VideoPlayer root page to preserve `SharedArrayBuffer` and the existing multi-thread WASM capability.
- Bumped the COI service-worker URL to `coi-serviceworker.js?v=111` so the browser is prompted to update the service worker.

## Repository layout

```text
videoplayer/
  index.html                 # Vocal Remover, COEP enabled
  coi-serviceworker.js       # COEP injection excludes /petik/
  petik.js                   # Existing Petik-to-Vocal-Remover bridge
  dsp.js / worker.js / exporter.js / mp4mux.js / vp9webm.js / zip.js
  tests/
  petik/                     # Complete Petik Website v3.17.0
    index.html
    assets/
    icons/
    manifest.webmanifest
```

## Navigation

- Vocal Remover: `https://taupik15.github.io/videoplayer/`
- Petik Downloader: `https://taupik15.github.io/videoplayer/petik/`
- From Petik, tap `Vocal Remover` to return to the main page.
- Petik opens in a separate tab. The original Vocal Remover tab remains open so its in-memory processing workspace is not intentionally discarded. This is intentional: COEP is a document-level isolation policy, not a toggle that can be switched by hiding/showing panels in a single page.

## COEP behavior

The service worker is registered for the VideoPlayer repository scope. It checks the request pathname against the registered scope's `petik/` child directory. Requests to Petik return to the browser without `Cross-Origin-Embedder-Policy`, `Cross-Origin-Opener-Policy`, or `Cross-Origin-Resource-Policy` being added. Requests to VideoPlayer's root continue to receive those headers as before.

The `v=111` query change is included to trigger an update check from the root page. After uploading, open the VideoPlayer root once, allow it to reload/update its service worker, then open Petik. If an old service worker remains in control, one refresh after the update may be needed. Do not clear all Safari website data unless the normal reload fails; it may remove local app settings and history.

## Petik behavior and API routing

Petik source files are copied from `Petik-Website-v3.17.0.zip`. Its downloader application logic is not reimplemented in VideoPlayer. Its existing public APIs remain external dependencies:

- YouTube only: `https://petik-universal-api-i3u5.onrender.com`
- Other supported social platforms: `https://petik-universal-api-masx.onrender.com`

The existing Cobalt fallbacks and Petik settings are preserved. The old standalone Petik repository at `https://taupik15.github.io/petik/` is not modified and remains available as a fallback.

## Vocal Remover behavior retained

- Models: Spleeter, UVR 9482, and Kim Vocal 2.
- Threads: 1, 2, and 3, subject to device/browser capability.
- Existing chunk choices, including no chunking; Stop/Resume; batch; ZIP; timing; File Manager; previews; and audio/video export.
- Linked-video workflow still extracts audio only first. Full linked video retrieval remains deferred until the user presses the final video download action.
- File Manager continues to use the selected local file without re-downloading it.
- No Render export backend and no Cloudflare R2 are introduced.

## Deploy from iPhone

1. Download and extract `VideoPlayer-v10.10.0-Integrated.zip` with the Files app.
2. Open the inner `videoplayer/` folder.
3. In the GitHub repository `taupik15/videoplayer`, replace the repository-root files with the **contents** of that folder. Keep `petik/` as a folder at the repo root. Do not upload an outer `videoplayer/videoplayer/` folder.
4. Do not delete the old `taupik15/petik` repository. It is retained as a fallback.
5. After GitHub Pages publishes, open `https://taupik15.github.io/videoplayer/` once and let the page apply the COI service-worker update. Then navigate to Petik using the menu.
6. Confirm that Petik opens at `/videoplayer/petik/`, and its `Vocal Remover` link returns to the root page.

No Node.js, PC, paid service, new backend, Render deployment, or Cloudflare R2 bucket is required for this static-site integration.

## Tests

Run from the inner `videoplayer/` folder:

```bash
node tests/self-test.js
node tests/petik-bridge-test.js
node tests/preview-integration-test.js
node tests/vp9webm-test.js
node tests/petik-navigation-test.js
```

Static tests do not replace real iPhone Safari/Android Chrome testing, real ONNX inference, live Petik API calls, current Render health verification, or real device OPFS/quota testing. See `QA-REPORT-v10.10.0.md` and `KNOWN-ISSUES-v10.10.0.md`.

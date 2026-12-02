# VideoPlayer v10.9.1 — Vocal Remover + Petik Downloader

Static browser application designed for GitHub Pages. VideoPlayer now offers two separate views in one website: the existing local Vocal Remover and the original Petik Downloader website embedded in an iframe. No export companion server, Render service, Cloudflare R2 bucket, or separate integration backend is required.

## v10.9.1 changes

- Fixed the menu visibility bug: `.app-view { display:grid }` had overridden the browser default for the `hidden` attribute, leaving both views in the document flow. Added an explicit `[hidden] { display:none!important }` rule so the inactive view is actually hidden.
- Changed the iframe to eager loading after its URL is assigned on menu open, avoiding an additional lazy-load threshold on mobile browsers.
- Bumped the COI bootstrap cache query to `v=110`.


- Added a two-tab navigation: **Vocal Remover** and **Petik Downloader**.
- Petik is loaded on demand from `https://taupik15.github.io/petik/` inside a same-origin iframe. The original Petik repository, UI, JavaScript, settings, API routing, and feature set remain separate and are not copied into VideoPlayer.
- Added an iframe reload control and an **Buka di tab baru** fallback link for browser/hosting frame restrictions.
- Added keyboard-accessible tab navigation, URL hash navigation (`#vocal` / `#petik`), and a compact cream/beige mobile layout.
- Clarified the Vocal Remover link-import card as an audio-import path, distinct from the full Petik Downloader menu.
- Updated the COI service-worker URL version to make the changed bootstrap easier to refresh.
- Retained the full-client local export architecture and all existing processing features from v10.8.0.

## Deploy

1. Extract this ZIP.
2. Open the `videoplayer/` folder.
3. Upload the contents of that folder to the root of the existing VideoPlayer GitHub Pages repository (do not create a nested `videoplayer/videoplayer/` folder).
4. Keep the Petik GitHub Pages site available at `https://taupik15.github.io/petik/`. The iframe points to that exact URL.
5. No backend deployment or API configuration is required. Petik's existing public APIs remain external dependencies for Petik's own downloader and the Vocal Remover link-import/export workflow.

## Navigation behavior

- The default view is Vocal Remover.
- Tap **Petik Downloader** to load the original Petik site inside VideoPlayer. The iframe is not fetched until the menu is opened for the first time.
- Tap **Vocal Remover** to return to the existing processing interface. The iframe is kept mounted after first load so moving between menus does not intentionally reset Petik's current page state.
- `#petik` opens the Petik view directly; `#vocal` opens Vocal Remover. Browser back/forward follows view changes.
- The **Buka di tab baru** link remains available as a fallback. GitHub Pages does not expose user-controlled HTTP response-header configuration, so the live `X-Frame-Options` / CSP framing behavior and the actual iPhone Safari download flow still require device testing.

## Workflow A — Petik Downloader menu

The embedded area is the existing Petik website, not a reimplementation. Its supported platforms, quality choices, audio/video/photo options, gallery, multi-selection, ZIP download, settings, history, and current API routes remain owned by Petik. If the iframe appears blank or is blocked, use **Buka di tab baru**; do not install a proxy or alter the API routing as a workaround without a separate review.

## Workflow B — Vocal Remover public link

1. Paste a supported public video link in **Impor audio dari tautan** and inspect it.
2. Preview uses native progressive playback; it does not download the full source file.
3. Press **Ekstrak Audio**. Petik audio-only is attempted first; Cobalt audio-only remains the fallback.
4. Process the audio with Vocal Remover as usual.
5. Press **Siapkan Unduhan**. The browser encodes the processed vocal track to AAC locally. No full source video is fetched at this stage.
6. Press **Unduh Video**. Only now is the selected video source requested from Petik. The source is streamed to OPFS where available, inspected locally, and remuxed with the prepared vocal AAC.
7. When local export is complete, press **Unduh Hasil**. This second tap directly starts the browser download in a fresh user gesture, which is more reliable after a long transfer/processing operation.

The API routing remains: YouTube-only links use `https://petik-universal-api-i3u5.onrender.com`; other supported social links use `https://petik-universal-api-masx.onrender.com`. No separate video-export backend is used. Petik's own availability, file-size, and duration limits still apply.

## Workflow C — File Manager

1. Select a local video file.
2. `Siapkan Model` becomes available; the video audio is extracted internally.
3. Press `Proses`.
4. After the vocal output is ready, press `Simpan Vokal ke Video`.
5. The same selected local File remains the source and is not re-downloaded.

The File Manager export path is intentionally retained. It uses the existing MP4/MOV remuxer and Blob-backed download flow; video data is kept as Blob/File slices rather than copied into a single JavaScript ArrayBuffer. The user has previously tested a 900 MB local source producing an output of about 1 GB, but this is not a guarantee for other devices/files.

## Export limits and browser storage

- OPFS is origin-private temporary browser storage, not a permanent user-visible folder or cloud storage. Available quota depends on the browser/device and can be insufficient for a large source. The app checks the browser-reported estimate when available, but the estimate is not a reservation and the write can still fail later.
- If OPFS is unsupported, the app permits only a bounded in-memory fallback of 48 MB on mobile-like user agents and 128 MB otherwise. Larger sources are stopped with an explicit message.
- Safari iPhone does not support `showSaveFilePicker`; the final output uses the existing anchor/object-URL browser download flow.
- The current MP4/MOV remuxer supports non-fragmented files with supported video codecs (`avc1`, `avc3`, `hvc1`, `hev1`, `dvh1`, `dvhe`, `vp09`) and maintains a 32-bit MP4 size/offset ceiling near 4 GB. Unsupported or fragmented input is rejected clearly.
- The new AAC track is added without video re-encoding. The original audio media bytes remain in the MP4 media data block even though their track is removed from the new movie metadata; therefore output size is larger than the source by approximately the new AAC track size.
- Petik API health `maxFileMB` and duration limits remain authoritative. No unlimited file-size guarantee is made.

## Retained features

Spleeter, UVR 9482, Kim Vocal 2; thread choices 1/2/3; all chunking choices including No Chunking; Stop/Resume; batch processing and ZIP; elapsed-time reporting; WAV/MP3/AAC export; vocal-only workflow; linked preview and synchronized lower controls; local File Manager; AAC replacement/mixing; audio offset; MP4/MOV remux; VP9 preview compatibility; cream/beige mobile UI. No instrumental/residual export is included.

## Tests

Run from this folder with Node.js:

```bash
node tests/self-test.js
node tests/petik-bridge-test.js
node tests/preview-integration-test.js
node tests/vp9webm-test.js
node tests/petik-iframe-test.js
```

Automated tests use mocks and static checks. They do not substitute for live Petik iframe framing/header verification, clipboard and download behavior, real ONNX inference, actual Safari iPhone/Android testing, OPFS quota testing, or multi-hundred-megabyte transfer testing.

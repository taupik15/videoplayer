# VideoPlayer v10.8.0 — Vocal Remover + Full-Client Video Export

Static browser application designed for GitHub Pages. No export companion server, Render service, Cloudflare R2 bucket, or `apiBase` is required.

## v10.8.0 changes

- Linked video export no longer depends on `video-export-server`, `VideoExportClient`, `apiBase`, or R2.
- The social route is pinned to the current Petik social API; YouTube uses the separate YouTube-only Petik API.
- `Siapkan Unduhan` prepares the AAC vocal track locally and does not request the full source video.
- The final `Unduh Video` action requests the selected source quality from Petik and streams the video into the browser's Origin Private File System (OPFS), when supported.
- The OPFS-backed File is analyzed and passed through the same local MP4/MOV remuxer used for File Manager exports. The source video stream is copied without re-encoding; the vocal AAC track is written as a new audio track.
- Browsers without OPFS can use a bounded memory fallback for smaller files only. Large link downloads are stopped with an explicit message rather than intentionally accumulating unbounded chunks in RAM.
- Temporary OPFS source files are removed when the user clears/replaces the video in VideoPlayer.

## Deploy

1. Extract this ZIP.
2. Open the `videoplayer/` folder.
3. Upload the contents of that folder to the root of the existing GitHub Pages repository (do not create a nested `videoplayer/videoplayer/` folder).
4. Ensure `index.html`, `worker.js`, `petik.js`, `exporter.js`, `mp4mux.js`, and their supporting assets are all at the repository root.
5. No backend deployment or API configuration is required. Petik's existing public APIs remain external dependencies for link inspection, audio-only extraction, and the final source retrieval.

## Workflow A — public link

1. Paste a supported public video link and inspect it.
2. Preview uses native progressive playback; it does not download the full source file.
3. Press **Ekstrak Audio**. Petik audio-only is attempted first; Cobalt audio-only remains the fallback.
4. Process the audio with Vocal Remover as usual.
5. Press **Siapkan Unduhan**. The browser encodes the processed vocal track to AAC locally. No full source video is fetched at this stage.
6. Press **Unduh Video**. Only now is the selected video source requested from Petik. The source is streamed to OPFS where available, inspected locally, and remuxed with the prepared vocal AAC.
7. When local export is complete, press **Unduh Hasil**. This second tap directly starts the browser download in a fresh user gesture, which is more reliable after a long transfer/processing operation.

The API routing remains: YouTube-only links use `https://petik-universal-api-i3u5.onrender.com`; other supported social links use `https://petik-universal-api-masx.onrender.com`. The UI does not use a separate export backend. Petik's own availability, file-size, and duration limits still apply.

## Workflow B — File Manager

1. Select a local video file.
2. `Siapkan Model` becomes available; the video audio is extracted internally.
3. Press `Proses`.
4. After the vocal output is ready, press `Simpan Vokal ke Video`.
5. The same selected local File remains the source and is not re-downloaded.

The File Manager export path is intentionally retained. It uses the existing MP4/MOV remuxer and Blob-backed download flow; video data is kept as Blob/File slices rather than copied into a single JavaScript ArrayBuffer. The user has previously tested a 900 MB local source producing an output of about 1 GB, but this is not a guarantee for other devices/files.

## Export limits and browser storage

- OPFS is origin-private temporary browser storage, not a permanent user-visible folder or cloud storage. Available quota depends on the browser/device and can be insufficient for a large source. The app checks the browser-reported estimate when available, but the estimate is not a reservation and the write can still fail later.
- If OPFS is unsupported, the app permits only a bounded in-memory fallback (96 MB on mobile-like user agents; 256 MB otherwise). Larger sources are stopped with an explicit message.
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
```

Automated tests use mocks and static checks. They do not substitute for live Petik link downloads, real ONNX inference, actual Safari iPhone/Android testing, OPFS quota testing, or multi-hundred-megabyte transfer testing.

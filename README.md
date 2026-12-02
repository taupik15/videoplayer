# VideoPlayer v10.5.1 — Vocal Remover + Direct Video Link

VideoPlayer is a static browser application for separating vocals and replacing a video's audio with the processed vocal track. This release adds direct-link audio extraction, deferred linked-video retrieval, local-video audio extraction, video quality selection, and named audio output while preserving the v10.4 preview and VP9 compatibility work.

## v10.5.1 changes

- **Direct link → audio-only first:** after link inspection, the explicit `Ekstrak Audio` action requests Petik `/api/download` with `mode: "audio"` and downloads only the returned audio file. If Petik audio-only extraction fails, the app tries the two configured Cobalt services. It does not call Petik's full-video download endpoint.
- **Lower preview fix (10.5.1):** the lower video player now independently opens the same progressive preview URL using CORS then non-CORS playback retries. It confirms decoded video readiness before displaying a “ready” status, guards stale link loads, and rebinds after audio extraction.
- **Preview is progressive/native:** the upper link preview uses the Petik preview URL, direct CDN URL, then Cobalt candidates using the browser's native media streaming path. Preview code no longer fetches the entire remote preview into a Blob. Browser buffering and HTTP Range behavior still depend on the source server.
- **Full remote video is deferred:** the full video is fetched through Petik only when `Simpan Vokal ke Video` is pressed. The selected quality is sent to Petik `/api/download` at that point.
- **Local video workflow:** choosing a video from File Manager loads its local preview but does not extract audio automatically. Press `Ekstrak Audio dari Video Lokal`; the audio track is read from the same local file. Export uses that original local File object and does not download the source again.
- **Audio filenames:** the audio export panel now has an editable `Nama file audio hasil` field. WAV/MP3 outputs and segmented files use that base name.
- **Video quality:** linked-video quality choices are populated from Petik `videoOptions` when supplied. If inspection has no specific list, the UI provides Petik's standard quality caps: best available, 1080p, 720p, 480p, and 360p. These are maximum-quality requests; the extractor may select a lower available source. Local-file export stays at the original local resolution.
- **Final mux:** the original video stream is copied by the existing MP4/MOV remux path while the processed vocal audio is encoded to AAC. The temporary VP9 preview remux remains separate from final export.
- **Retained v10.4 work:** upper/lower preview integration, VP9-to-WebM temporary preview compatibility, companion AAC/MP3 audio, playback synchronization, cleanup, and stale-operation guards remain in place.

## Workflow A — paste a public video link

1. Paste a supported public video URL and let Petik inspect the link.
2. The upper preview and lower video preview attempt native progressive playback. This is not a user-facing full-file download.
3. Press `Ekstrak Audio`. VideoPlayer first requests `mode: audio` from the platform-routed Petik API. If that fails, it tries the configured Cobalt services in audio-only mode. Only audio is downloaded for the separation step.
4. Choose the existing Vocal Remover model and process the audio.
5. Save the processed vocal audio with the editable output filename, or press `Simpan Vokal ke Video`.
6. Only at final video export does VideoPlayer request the full source video through Petik, using the selected quality cap. The source video and processed vocal audio are then combined.

Petik audio-only extraction follows the same `/api/download` contract used by the current Petik web client. Cobalt audio-only extraction is the fallback when the Petik audio request fails. If neither service supports the platform, returns a compatible audio format, or allows the request, the app reports failure rather than silently downloading the full video. The user can retry after the service is available or use a local source file.

## Workflow B — choose a video from File Manager

1. Choose a local video file. VideoPlayer displays its lower preview and keeps the local File object as the video source.
2. Press `Ekstrak Audio dari Video Lokal` to read the audio track from that file.
3. Process the extracted audio with Vocal Remover.
4. Export audio, or press `Simpan Vokal ke Video` to replace/mix the audio in the same local video.

The local source is never re-downloaded. The new output is a separate file; the original File Manager source is not overwritten.

## Quality and naming

- **Linked source:** `Kualitas video sumber` is a quality cap passed to Petik only during final export. The extractor chooses the best stream at or below that cap when it can. If Petik cannot provide a quality-specific stream, the request may fall back or fail according to the backend response.
- **Local source:** `Asli (file perangkat)` is retained; no source download or video re-encode is performed.
- **Video output:** `Nama file hasil` is editable. If blank, it is generated from the video title/file name with `-vokal` appended.
- **Audio output:** `Nama file audio hasil` is editable. If blank, it is generated from the source title/file name with `-vokal` appended. File extension is assigned by the selected output format.
- **AAC bitrate:** the video export AAC bitrate setting controls the newly encoded vocal audio, not video resolution.

## API routing

- YouTube only: `https://petik-universal-api-i3u5.onrender.com` (`role=youtube`).
- Other supported social platforms: `https://petik-universal-api-masx.onrender.com` (`role=social`), with the configured health-check fallback to `https://petik-universal-api.onrender.com`.
- Cobalt services: `https://rue-cobalt.xenon.zone` and `https://cobaltapi.cjs.nz` for public preview and fallback audio-only extraction. Primary audio-only requests go to the platform-routed Petik API.
- Full linked-video retrieval remains on Petik `/api/download` and its same-origin temporary file endpoint. Cobalt media URLs are not used as final video-export sources.

## Important limits and behavior

- Native preview streams progressive media from a URL. The browser may request media ranges or buffer additional data during playback; the app no longer proactively fetches the whole remote preview as a Blob. Whether the server supports efficient Range streaming is outside the static app's control.
- The app relies on CORS/HTTP Range behavior, public media access, and source URL lifetime. Some providers expire or block preview URLs. If the native preview chain fails, the app reports that preview is unavailable; it does not silently fetch a full Blob as a workaround.
- Cobalt fallback services may not support every platform listed by Petik. Primary audio-only extraction is attempted through the platform-routed Petik API first. The active Petik backend still determines which platforms and source formats it can extract.
- Cobalt audio is size-limited to 96 MiB in this browser implementation. Oversized audio is rejected with an error.
- Petik full-video fetch remains limited by the active API's duration/file-size limits and the browser's available storage/memory. The UI aborts export download when the user presses Stop.
- Final video remux currently depends on the existing MP4/MOV demuxer and compatible AAC video-source audio format support; fragmented MP4 and unsupported codec/sample-table layouts can be rejected. The application does not transcode arbitrary video codecs.
- The VP9 remux module remains a preview compatibility helper. It copies supported VP9 packets into a temporary WebM preview; it does not convert VP9 to H.264. The final video export keeps the original video packets.
- On local sources, the audio demuxer supports AAC/MP3 in supported MP4/MOV layouts. Other short media may use browser audio decoding within the app's device memory limits. Some video/audio formats will be rejected clearly.
- The source ZIP supplied for this task contains the VideoPlayer client only, not the deployed Petik backend source. No Render service code, environment variables, API deployment, or GitHub repository was changed.
- Automated tests passed in this environment. Live Petik/Render/Cobalt extraction, the actual Instagram Reel, physical iPhone Safari and Android Chrome playback, and real ONNX model inference were not performed here. See `KNOWN-ISSUES-v10.5.1.md` and `IPHONE-MANUAL-QA.md`.

## Preserved functionality

Spleeter, UVR 9482, Kim Vocal 2; thread choices 1/2/3; chunk choices including No Chunking; Stop/Resume; batch processing and ZIP; elapsed-time reporting; WAV/MP3 export; vocal-only workflow; original/result video preview; AAC replacement/mixing; audio offset; MP4 passthrough; VP9 preview compatibility; cream/beige UI; local-file import. No instrumental/residual export is included.

## Automated QA

Run from the extracted project folder:

```sh
node tests/self-test.js
node tests/petik-bridge-test.js
node tests/vp9webm-test.js
node tests/preview-integration-test.js
```

The tests cover DSP/resampling, audio export, MP4/MOV remux, byte-identical VP9 video packets, VP9 MP4-to-WebM preview remux, Petik role routing, mocked Petik audio-only extraction, Cobalt audio fallback, API quality propagation, source-code syntax, deferred linked-video retrieval, local no-redownload behavior, progressive preview wiring, and release-version consistency.

Mock responses are not live-service tests. Automated media-container checks are not a substitute for real iPhone Safari/Android Chrome playback.

## GitHub Pages deployment

1. Extract `VideoPlayer-v10.5.1-Final.zip`.
2. Open the single `videoplayer/` folder in the archive.
3. Upload the contents of that folder to the root of the GitHub Pages repository (the folder itself should not become a nested `videoplayer/videoplayer/` directory).
4. Keep all scripts in the same relative directory as `index.html`.
5. Serve over HTTPS. WASM multithreading requires a secure, cross-origin-isolated context.
6. Ensure Render `ALLOWED_ORIGINS` includes the actual GitHub Pages origin.

No Node.js, npm, or build step is needed to deploy the static app. This package does not commit, push, or deploy GitHub changes.

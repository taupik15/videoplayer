# VideoPlayer v10.7.0 — Vocal Remover + Direct Video Link

VideoPlayer is a static browser application for separating vocals from audio/video and replacing a video's audio with the processed vocal track. This release fixes the linked lower preview by mirroring the same upper video source and removes the manual local-video audio extraction step.

## v10.7.0 changes

- **Same-source linked preview:** the lower preview draws frames from the same upper Petik preview element through a canvas mirror. It does not fetch or decode a second video stream. It follows the upper preview's playback position and transport controls.
- **Audio selector for link preview:** choose whether to hear the original source audio or the processed Vocal Remover audio. Processed audio is synchronized to the upper video timeline. Only one audio source is audible at a time.
- **Local video auto-preparation:** selecting a local video automatically reads its audio track into the existing Vocal Remover source pipeline. There is no separate `Ekstrak Audio dari Video Lokal` button.
- **Local source preserved:** the same selected local File object remains the preview/export source. It is not downloaded again or routed through Petik/Cobalt.
- **Linked native download workflow:** `Siapkan Unduhan` uploads only the processed vocal PCM pieces to the companion server/R2. It does not fetch the full source video. The source is requested from Petik only after the user presses `Unduh Video`; the server remuxes it with FFmpeg, stores the result in R2, then redirects the browser to a signed `Content-Disposition: attachment` download URL. The companion server is included in the top-level ZIP but must be deployed separately and configured before this feature becomes active.
- **No processing downgrade:** model choice, model quality, inference precision, thread options, and chunk settings are preserved.

## Workflow A — paste a public video link

1. Paste a supported public video URL and let Petik inspect it.
2. The upper preview opens using the Petik preview URL, CDN URL, and configured Cobalt fallback as available.
3. The lower preview mirrors frames from that same upper video element. It does not load a second video URL. The lower preview now has its own synchronized play/pause, −10/+10-second skip, and timeline controls; these operate the same upper video element.
4. Press `Ekstrak Audio`. VideoPlayer first requests `mode: audio` from the platform-routed Petik API. If that fails, it tries the configured Cobalt services in audio-only mode.
5. Run Vocal Remover as usual.
6. Once the complete vocal result is ready, select `Dengarkan hasil vokal` under the lower preview to hear the processed audio synchronized with the upper video's timeline. Select `Dengarkan audio asli` to restore the source audio.
7. Save the processed vocal audio, or press `Siapkan Unduhan`. This sends the completed vocal PCM in sequential parts to the companion server/R2; the source video is not fetched. Press `Unduh Video` to start the server-side Petik source fetch, FFmpeg mux, and native browser download.

The lower preview is a visual mirror, not an independent second player. It shares the upper player's media timeline and has its own play/pause, ±10-second, and seek controls. The two audio tracks are selectable, not mixed simultaneously in the preview.

## Workflow B — choose a video from File Manager

1. Choose a local video file.
2. VideoPlayer displays its local preview and automatically reads the audio track from the same selected File object.
3. Once the audio is ready, press `Siapkan model`, then `Proses semua`, just like the ordinary audio-file workflow.
4. Export the vocal audio, or press `Simpan Vokal ke Video` to replace/mix the audio in the same local video.

There is no longer a manual `Ekstrak Audio dari Video Lokal` step. The original local File object stays selected for preview and final export and is never re-downloaded. The output is a separate file; the original is not overwritten.

## Quality and naming

- **Linked source:** `Kualitas video sumber` is stored in the server job and passed to Petik only after the user presses `Unduh Video`. Petik's `videoOptions` are preferred; otherwise the UI uses standard maximum-quality caps. The extractor may choose a lower available quality. FFmpeg copies the selected source video stream without re-encoding.
- **Local source:** `Asli (file perangkat)` is retained; the source video is not downloaded or re-encoded.
- **Video output:** `Nama file hasil` is editable. If blank, it is generated from the video title/file name with `-vokal` appended.
- **Audio output:** `Nama file audio hasil` is editable. If blank, it is generated from the source title/file name with `-vokal` appended.
- **AAC bitrate:** the video export AAC bitrate controls the newly encoded vocal audio, not video resolution.

## API routing

- YouTube only: `https://petik-universal-api-i3u5.onrender.com` (`role=youtube`).
- Other supported social platforms: `https://petik-universal-api-masx.onrender.com` (`role=social`), with the configured health-check fallback to `https://petik-universal-api.onrender.com`.
- Cobalt services: `https://rue-cobalt.xenon.zone` and `https://cobaltapi.cjs.nz` for public preview and audio-only fallback extraction.
- Full linked-video retrieval runs on the companion server through Petik `/api/download` and its same-origin temporary file endpoint. Cobalt media URLs are not used as final video-export sources.

## Important limits and behavior

- The upper link preview still depends on a public playable progressive media stream. If it cannot decode, the lower mirror cannot show it either.
- The lower preview offers play/pause, −10/+10-second skip, and seek controls that operate the shared upper video element; the image still uses one decoder.
- The original and processed audio modes are mutually exclusive in the preview. Selecting vocal audio mutes the source video element and plays the processed vocal audio in sync; switching back restores original audio.
- A processed-audio preview Blob is assembled from completed vocal pieces. Very long outputs may require additional browser storage/memory on iPhone; completed vocal pieces remain available for normal export if preview audio preparation fails.
- Cobalt audio fetch remains limited to 96 MiB in this browser implementation. Unsupported source codecs/layouts are reported instead of silently reducing processing quality.
- Local MP4/MOV video demux supports AAC/MP3 audio in supported sample-table layouts. Fragmented MP4 and unsupported codecs/edit lists may fail during automatic audio preparation.
- Linked export requires the companion server to be deployed with Cloudflare R2 and `video-export-config.js` configured. If the endpoint is blank, remote link export stays disabled; it does not fall back to a browser-side full-video Blob download. The server has configurable audio/source/output size caps, and its selected Render plan must have enough temporary disk for both the source and final mux file. A 200 MB source requires additional temporary space for the completed output and audio; the configured cap is not a guarantee that every hosting plan can process that size.
- The ZIP contains the static VideoPlayer frontend plus a separate `video-export-server/` deployment package. The server package does not modify the existing Petik Render backend; it calls the established Petik download API and requires its own Render service, CORS allowlist, and Cloudflare R2 bucket. Completed objects live in R2; temporary FFmpeg work files are on the server filesystem only while processing. Render Free services can spin down after 15 minutes without inbound traffic and have ephemeral filesystems; file changes are lost on restart or spin-down and Free services cannot attach persistent disks. The page polls during processing, but a platform restart can still interrupt the mux and require retrying the job. Once the R2 result is complete, browser download is served directly from R2 and supports byte-range requests while the signed URL remains valid.
- Automated tests passed in this environment; live Petik/Render/Cobalt extraction, actual social-media source playback, real ONNX inference, and physical iPhone/Android tests were not performed. See `KNOWN-ISSUES-v10.7.0.md` and `IPHONE-MANUAL-QA.md`.

## Preserved functionality

Spleeter, UVR 9482, Kim Vocal 2; thread choices 1/2/3; all chunk choices including No Chunking; Stop/Resume; batch processing and ZIP; elapsed-time reporting; WAV/MP3 export; vocal-only workflow; linked preview; local File Manager preview/export; AAC replacement/mixing; audio offset; MP4/MOV remux; VP9 preview compatibility; cream/beige mobile UI. No instrumental/residual export is included.

## Automated QA

Run the frontend tests from the extracted `videoplayer/` folder. Run the companion server tests from `video-export-server/`:

```sh
node tests/self-test.js
node tests/petik-bridge-test.js
node tests/vp9webm-test.js
node tests/preview-integration-test.js

# In video-export-server/ (requires Node 22 and FFmpeg)
npm test
```

Tests cover DSP/resampling, audio export, MP4/MOV remux, byte-identical VP9 video packets, Petik role routing, audio-only extraction contracts, server-side link job upload, source retrieval only after Unduh, native attachment redirect, range-download flow, same-source lower canvas mirroring, synchronized audio-source switching, automatic local-video audio preparation, and source-code syntax. Mock responses are not live-service tests. Automated checks do not replace iPhone Safari/Android Chrome playback.

## GitHub Pages deployment

1. Extract `VideoPlayer-v10.7.0-Final.zip`.
2. Open the single `videoplayer/` folder in the archive.
3. Upload the contents of that folder to the root of the GitHub Pages repository (avoid nesting it as `videoplayer/videoplayer/`).
4. Keep all scripts in the same relative directory as `index.html`.
5. Enable GitHub Pages over HTTPS, then run the physical-device QA checklist.


## Companion server deployment

The top-level ZIP also contains `video-export-server/`. Follow `video-export-server/DEPLOY.md` to create the private R2 bucket, deploy the Docker service, set the API/CORS credentials, and then set `apiBase` in `videoplayer/video-export-config.js`. R2 credentials must stay on the server and must never be copied to frontend JavaScript. Until that companion service is deployed and configured, link export remains safely disabled rather than downloading the full source into the page.

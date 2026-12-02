# VideoPlayer v10.6.0 — Vocal Remover + Direct Video Link

VideoPlayer is a static browser application for separating vocals from audio/video and replacing a video's audio with the processed vocal track. This release fixes the linked lower preview by mirroring the same upper video source and removes the manual local-video audio extraction step.

## v10.6.0 changes

- **Same-source linked preview:** the lower preview draws frames from the same upper Petik preview element through a canvas mirror. It does not fetch or decode a second video stream. It follows the upper preview's playback position and transport controls.
- **Audio selector for link preview:** choose whether to hear the original source audio or the processed Vocal Remover audio. Processed audio is synchronized to the upper video timeline. Only one audio source is audible at a time.
- **Local video auto-preparation:** selecting a local video automatically reads its audio track into the existing Vocal Remover source pipeline. There is no separate `Ekstrak Audio dari Video Lokal` button.
- **Local source preserved:** the same selected local File object remains the preview/export source. It is not downloaded again or routed through Petik/Cobalt.
- **Full linked video remains deferred:** full video retrieval still starts only when `Simpan Vokal ke Video` is pressed.
- **No processing downgrade:** model choice, model quality, inference precision, thread options, and chunk settings are preserved.

## Workflow A — paste a public video link

1. Paste a supported public video URL and let Petik inspect it.
2. The upper preview opens using the Petik preview URL, CDN URL, and configured Cobalt fallback as available.
3. The lower preview mirrors frames from that same upper video element. It does not load a second video URL. Playback and seeking are controlled from the upper preview.
4. Press `Ekstrak Audio`. VideoPlayer first requests `mode: audio` from the platform-routed Petik API. If that fails, it tries the configured Cobalt services in audio-only mode.
5. Run Vocal Remover as usual.
6. Once the complete vocal result is ready, select `Dengarkan hasil vokal` under the lower preview to hear the processed audio synchronized with the upper video's timeline. Select `Dengarkan audio asli` to restore the source audio.
7. Save the processed vocal audio, or press `Simpan Vokal ke Video`. Only at final video export does VideoPlayer request the full source video through Petik using the selected quality cap.

The lower preview is a visual mirror, not an independent second player. This avoids a second stream request and works without `HTMLMediaElement.captureStream()`, which is not supported by Safari/iOS according to current browser-compatibility data. The lower preview therefore follows the upper player's controls. The two audio tracks are selectable, not mixed simultaneously in the preview. See the browser-support references in the release QA notes if needed.

## Workflow B — choose a video from File Manager

1. Choose a local video file.
2. VideoPlayer displays its local preview and automatically reads the audio track from the same selected File object.
3. Once the audio is ready, press `Siapkan model`, then `Proses semua`, just like the ordinary audio-file workflow.
4. Export the vocal audio, or press `Simpan Vokal ke Video` to replace/mix the audio in the same local video.

There is no longer a manual `Ekstrak Audio dari Video Lokal` step. The original local File object stays selected for preview and final export and is never re-downloaded. The output is a separate file; the original is not overwritten.

## Quality and naming

- **Linked source:** `Kualitas video sumber` is passed to Petik only during final export. Petik's `videoOptions` are preferred; otherwise the UI uses standard maximum-quality caps. The extractor may choose a lower available quality.
- **Local source:** `Asli (file perangkat)` is retained; the source video is not downloaded or re-encoded.
- **Video output:** `Nama file hasil` is editable. If blank, it is generated from the video title/file name with `-vokal` appended.
- **Audio output:** `Nama file audio hasil` is editable. If blank, it is generated from the source title/file name with `-vokal` appended.
- **AAC bitrate:** the video export AAC bitrate controls the newly encoded vocal audio, not video resolution.

## API routing

- YouTube only: `https://petik-universal-api-i3u5.onrender.com` (`role=youtube`).
- Other supported social platforms: `https://petik-universal-api-masx.onrender.com` (`role=social`), with the configured health-check fallback to `https://petik-universal-api.onrender.com`.
- Cobalt services: `https://rue-cobalt.xenon.zone` and `https://cobaltapi.cjs.nz` for public preview and audio-only fallback extraction.
- Full linked-video retrieval remains on Petik `/api/download` and its same-origin temporary file endpoint. Cobalt media URLs are not used as final video-export sources.

## Important limits and behavior

- The upper link preview still depends on a public playable progressive media stream. If it cannot decode, the lower mirror cannot show it either.
- The lower preview follows the upper preview's play/pause/seek/time position. It does not have independent transport controls because both views share one video decoder.
- The original and processed audio modes are mutually exclusive in the preview. Selecting vocal audio mutes the source video element and plays the processed vocal audio in sync; switching back restores original audio.
- A processed-audio preview Blob is assembled from completed vocal pieces. Very long outputs may require additional browser storage/memory on iPhone; completed vocal pieces remain available for normal export if preview audio preparation fails.
- Cobalt audio fetch remains limited to 96 MiB in this browser implementation. Unsupported source codecs/layouts are reported instead of silently reducing processing quality.
- Local MP4/MOV video demux supports AAC/MP3 audio in supported sample-table layouts. Fragmented MP4 and unsupported codecs/edit lists may fail during automatic audio preparation.
- Final linked-video download and MP4/MOV remux remain constrained by the active API, browser storage/memory, and the existing 4 GiB offset safety bound.
- The ZIP contains the VideoPlayer client only. It does not modify Petik Render backend source, environment variables, CORS settings, GitHub repository, or deployments.
- Automated tests passed in this environment; live Petik/Render/Cobalt extraction, actual social-media source playback, real ONNX inference, and physical iPhone/Android tests were not performed. See `KNOWN-ISSUES-v10.6.0.md` and `IPHONE-MANUAL-QA.md`.

## Preserved functionality

Spleeter, UVR 9482, Kim Vocal 2; thread choices 1/2/3; all chunk choices including No Chunking; Stop/Resume; batch processing and ZIP; elapsed-time reporting; WAV/MP3 export; vocal-only workflow; linked preview; local File Manager preview/export; AAC replacement/mixing; audio offset; MP4/MOV remux; VP9 preview compatibility; cream/beige mobile UI. No instrumental/residual export is included.

## Automated QA

Run from the extracted project folder:

```sh
node tests/self-test.js
node tests/petik-bridge-test.js
node tests/vp9webm-test.js
node tests/preview-integration-test.js
```

Tests cover DSP/resampling, audio export, MP4/MOV remux, byte-identical VP9 video packets, Petik role routing, audio-only extraction contracts, deferred linked-video retrieval, same-source lower canvas mirroring, synchronized audio-source switching, automatic local-video audio preparation, and source-code syntax. Mock responses are not live-service tests. Automated checks do not replace iPhone Safari/Android Chrome playback.

## GitHub Pages deployment

1. Extract `VideoPlayer-v10.6.0-Final.zip`.
2. Open the single `videoplayer/` folder in the archive.
3. Upload the contents of that folder to the root of the GitHub Pages repository (avoid nesting it as `videoplayer/videoplayer/`).
4. Keep all scripts in the same relative directory as `index.html`.
5. Enable GitHub Pages over HTTPS, then run the physical-device QA checklist.

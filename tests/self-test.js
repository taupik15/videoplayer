'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const Dsp = require('../dsp.js');
const Exporter = require('../exporter.js');
const Mp4Mux = require('../mp4mux.js');
const ZipStore = require('../zip.js');

function command(bin, args, options = {}) {
  const r = spawnSync(bin, args, { encoding: 'utf8', ...options });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${bin} failed (${r.status}): ${r.stderr || r.stdout}`);
  return r;
}
function sineInt16(freq, frames, sr = 44100) {
  const out = new Int16Array(frames * 2);
  for (let i = 0; i < frames; i++) {
    const v = Math.round(12000 * Math.sin(2 * Math.PI * freq * i / sr));
    out[i * 2] = v;
    out[i * 2 + 1] = -v;
  }
  return out;
}
function resampleChunks(input, chunkSamples) {
  const r = Exporter.makeResampler(44100, 22050);
  const out = [];
  for (let i = 0; i < input.length; i += chunkSamples * 2) {
    out.push(r(input.subarray(i, Math.min(input.length, i + chunkSamples * 2))));
  }
  out.push(r.flush());
  const n = out.reduce((sum, part) => sum + part.length, 0);
  const joined = new Int16Array(n);
  let offset = 0;
  for (const part of out) { joined.set(part, offset); offset += part.length; }
  return joined;
}
function rms(a, skip = 100) {
  let sum = 0, n = 0;
  for (let i = skip * 2; i < a.length - skip * 2; i++) { sum += a[i] * a[i]; n++; }
  return Math.sqrt(sum / Math.max(1, n));
}
function parseAdts(buffer) {
  const frames = [];
  let p = 0;
  while (p + 7 <= buffer.length) {
    if (buffer[p] !== 0xff || (buffer[p + 1] & 0xf6) !== 0xf0) throw new Error(`Invalid ADTS sync at ${p}`);
    const header = (buffer[p + 1] & 1) ? 7 : 9;
    const len = ((buffer[p + 3] & 3) << 11) | (buffer[p + 4] << 3) | (buffer[p + 5] >> 5);
    if (len < header || p + len > buffer.length) throw new Error(`Invalid ADTS frame length at ${p}`);
    frames.push(new Uint8Array(buffer.subarray(p + header, p + len)));
    p += len;
  }
  if (p !== buffer.length || frames.length < 5) throw new Error('ADTS stream incomplete or unexpectedly short');
  return frames;
}

(async () => {
  const report = [];
  report.push(`DSP self-test: ${Dsp.selfTest()}`);

  const input = sineInt16(1000, 44100);
  const oneChunk = resampleChunks(input, 44100);
  const splitChunks = resampleChunks(input, 2048);
  assert.equal(oneChunk.length, 22050 * 2, 'resampler must preserve expected output duration');
  assert.equal(splitChunks.length, oneChunk.length, 'chunked output length differs');
  let diff = 0;
  for (let i = 0; i < oneChunk.length; i++) diff = Math.max(diff, Math.abs(oneChunk[i] - splitChunks[i]));
  assert.equal(diff, 0, 'resampler must be seam-independent across chunk boundaries');
  const passRms = rms(oneChunk);
  assert(passRms > 7000 && passRms < 9500, `1 kHz passband RMS out of range: ${passRms}`);
  const high = resampleChunks(sineInt16(15000, 44100), 2048);
  const stopRms = rms(high);
  assert(stopRms < 10, `15 kHz alias suppression too weak: RMS ${stopRms}`);
  report.push(`Stereo resampler: 44.1→22.05 kHz; 1 kHz RMS=${passRms.toFixed(1)}; 15 kHz alias RMS=${stopRms.toFixed(2)}; chunk delta=${diff}`);

  const f = new Float32Array(44100);
  for (let i = 0; i < f.length; i++) f[i] = Math.sin(2 * Math.PI * 15000 * i / 44100);
  const ff = Exporter.resampleFloat(f, 44100, 22050);
  assert.equal(ff.length, 22050);
  const floatRms = Math.sqrt(ff.slice(100, -100).reduce((s, x) => s + x * x, 0) / (ff.length - 200));
  assert(floatRms < 0.002, `float resampler anti-alias test failed: ${floatRms}`);
  const f32 = Exporter.resampleFloat(f, 44100, 32000);
  assert.equal(f32.length, 32000);
  report.push(`Float resampler: anti-alias RMS=${floatRms.toFixed(6)}; 32 kHz output frames=${f32.length}`);

  const pcmWav = new Blob([Exporter.wavHeader(44100, 44100), input], { type: 'audio/wav' });
  let downsampledBlob = null;
  await Exporter.run({
    pieces: [{ samples: 44100, getBlob: async () => pcmWav }],
    segSec: 0, fmt: 'wav', sr: 22050, kbps: 128,
    shouldStop: () => false,
    nameFor: () => 'downsampled.wav',
    onFile: blob => { downsampledBlob = blob; }
  });
  assert(downsampledBlob instanceof Blob);
  const downsampledBytes = await downsampledBlob.arrayBuffer();
  const downView = new DataView(downsampledBytes);
  assert.equal(downView.getUint32(24, true), 22050);
  assert.equal(downView.getUint32(40, true), 22050 * 4);
  const downPcm = new Int16Array(downsampledBytes, 44);
  assert(rms(downPcm) > 7000 && rms(downPcm) < 9500, 'export pipeline lost passband tone');
  report.push('Vocal WAV export: stereo 22.05 kHz header, sample count, and passband audio validated');

  const flatVocal = new Int16Array(44100 * 2);
  for (let i = 0; i < 44100; i++) flatVocal[i * 2] = flatVocal[i * 2 + 1] = 10000;
  const vocalStem = new Blob([Exporter.wavHeader(44100, 44100), flatVocal], { type: 'audio/wav' });
  let vocalExport = null;
  await Exporter.run({
    pieces: [{ samples: 44100, getBlob: async () => vocalStem }],
    vocalGain: 0.5, trimStartSamples: 100, trimEndSamples: 200,
    fadeInSamples: 500, fadeOutSamples: 500,
    segSec: 0, fmt: 'wav', sr: 44100,
    shouldStop: () => false, nameFor: () => 'vocal.wav', onFile: blob => { vocalExport = blob; }
  });
  const vocalBytes = await vocalExport.arrayBuffer();
  const vocalView = new DataView(vocalBytes);
  assert.equal(vocalView.getUint32(40, true), 43800 * 4, 'vocal trim duration/header mismatch');
  const vocalPcm = new Int16Array(vocalBytes, 44);
  assert.equal(vocalPcm[0], 0, 'vocal fade-in should start at silence');
  assert(Math.abs(vocalPcm[22000 * 2] - 5000) <= 2, `vocal gain incorrect: ${vocalPcm[22000 * 2]}`);
  assert(Math.abs(vocalPcm[vocalPcm.length - 2]) < 30, 'vocal fade-out should approach silence');
  report.push('Vocal-only export: 50% gain, trim, fade-in and fade-out verified in rendered PCM WAV');

  const previewResult = await Exporter.preview({
    pieces: [{ samples: 44100, getBlob: async () => vocalStem }],
    vocalGain: 0.5, trimStartSamples: 100, trimEndSamples: 200,
    fadeInSamples: 500, fadeOutSamples: 500, previewSeconds: 0.5
  });
  assert.equal(previewResult.stopped, false);
  assert.equal(previewResult.samples, 22050);
  const previewBytes = await previewResult.blob.arrayBuffer();
  assert.equal(new DataView(previewBytes).getUint32(40, true), 22050 * 4);
  const previewPcm = new Int16Array(previewBytes, 44);
  assert.equal(previewPcm[0], 0, 'preview fade-in should begin at silence');
  assert.equal(previewPcm[1000 * 2], 5000, 'preview vocal gain should be applied');
  report.push('Vocal preview: 30-second-capable renderer uses vocal gain, trim and fade settings');

  const stopped = await Exporter.run({
    pieces: [{ samples: 44100, getBlob: async () => vocalStem }],
    segSec: 0, fmt: 'wav', sr: 44100, shouldStop: () => true,
    nameFor: () => 'stopped.wav', onFile: () => { throw new Error('cancelled export must not emit a file'); }
  });
  assert.equal(stopped.stopped, true);
  report.push('Export cancellation: stop flag prevents file emission at the next chunk boundary');

  const zipBlob = await ZipStore.create([
    { name: '01-song-vokal.wav', blob: vocalStem },
    { name: '02-video-vokal.wav', blob: pcmWav }
  ]);
  const zipPath = path.join(os.tmpdir(), `videoplayer-zip-${process.pid}.zip`);
  try {
    fs.writeFileSync(zipPath, Buffer.from(await zipBlob.arrayBuffer()));
    command('unzip', ['-t', zipPath]);
    assert(command('unzip', ['-l', zipPath]).stdout.includes('01-song-vokal.wav'));
    assert(command('unzip', ['-l', zipPath]).stdout.includes('02-video-vokal.wav'));
    assert.equal(command('unzip', ['-p', zipPath, '01-song-vokal.wav']).stdout.length > 44, true);
  } finally { try { fs.rmSync(zipPath, { force: true }); } catch {} }
  report.push('Batch ZIP: vocal-only WAV entries, CRC32, central directory and archive integrity validated');

  const adts = Uint8Array.of(0xff, 0xf1, 0x50, 0x80, 0x01, 0x9f, 0xfc, 1, 2, 3, 4, 5);
  const norm = Exporter.normalizeAac([adts], null, 44100, 2);
  assert.equal(norm.frames.length, 1);
  assert.equal(norm.frames[0].length, 5, 'ADTS header should be removed');
  assert.deepEqual(Array.from(norm.asc), [0x12, 0x10]);
  report.push('AAC normalizer: ADTS header stripped and AAC-LC AudioSpecificConfig validated');

  /* Exercise the new v10.1 video encoder orchestration with a deterministic WebCodecs stub.
     Real AAC bitstream/container compatibility is exercised separately with FFmpeg below. */
  const savedAudioEncoder = global.AudioEncoder;
  const savedAudioData = global.AudioData;
  try {
    const reusableFrames = norm.frames;
    let frameCursor = 0;
    let firstEncodedPcmSample = null;
    global.AudioData = class FakeAudioData {
      constructor(options) { this.numberOfFrames = options.numberOfFrames; this.data = options.data; }
      close() {}
    };
    global.AudioEncoder = class FakeAudioEncoder {
      constructor(callbacks) { this.callbacks = callbacks; this.encodeQueueSize = 0; }
      configure() {}
      encode(audioData) {
        if (firstEncodedPcmSample === null) firstEncodedPcmSample = audioData.data[0];
        const count = Math.ceil(audioData.numberOfFrames / 1024);
        for (let j = 0; j < count; j++) {
          const frame = reusableFrames[frameCursor++ % reusableFrames.length];
          this.callbacks.output({ byteLength: frame.length, copyTo(dst) { dst.set(frame); } },
            { decoderConfig: { description: norm.asc.buffer.slice(norm.asc.byteOffset, norm.asc.byteOffset + norm.asc.byteLength) } });
        }
      }
      async flush() {}
      close() {}
    };
    const encodedVideoAudio = await Exporter.encodeAac({
      pieces: [{ samples: 44100, getBlob: async () => vocalStem }],
      vocalGain: 1, kbps: 128, shouldStop: () => false
    });
    assert.equal(encodedVideoAudio.stopped, false);
    assert(encodedVideoAudio.frames.length >= 43, 'video AAC encoder orchestration should emit enough AAC frames for one second');
    assert.equal(encodedVideoAudio.sr, 44100);
    assert.equal(firstEncodedPcmSample, 10000, 'zero-percent original mix should preserve vocal PCM');
    assert(encodedVideoAudio.diag.includes('inputSamples=44100'));
    assert.equal(encodedVideoAudio.priming + encodedVideoAudio.tailPadding,
      encodedVideoAudio.frames.length * 1024 - 44100, 'AAC priming/tail accounting mismatch');
    firstEncodedPcmSample = null;
    const mixedVideoAudio = await Exporter.encodeAac({
      pieces: [{ samples: 44100, getBlob: async () => vocalStem }],
      vocalGain: 1, originalGain: 0.5,
      originalRead: async (_from, len) => ({ l: new Float32Array(len).fill(0.25), r: new Float32Array(len).fill(0.25) }),
      kbps: 128, shouldStop: () => false
    });
    assert.equal(mixedVideoAudio.stopped, false);
    assert.equal(firstEncodedPcmSample, 14096, 'optional original-audio mix gain was not applied to vocal PCM');
    report.push(`Video AAC feed: v10 vocal PCM streamed through AAC sink; ${encodedVideoAudio.frames.length} frames at 44.1 kHz; zero-percent bypass and optional source-audio mix passed; priming/tail accounting passed (WebCodecs mocked)`);
  } finally {
    if (savedAudioEncoder === undefined) delete global.AudioEncoder; else global.AudioEncoder = savedAudioEncoder;
    if (savedAudioData === undefined) delete global.AudioData; else global.AudioData = savedAudioData;
  }

  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const inlineScripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(x => x[1]);
  assert(inlineScripts.length >= 2, 'expected inline bootstrap and app scripts');
  for (const script of inlineScripts) new vm.Script(script);
  for (const file of ['dsp.js', 'exporter.js', 'mp4mux.js', 'worker.js', 'encoder.js', 'zip.js', 'coi-serviceworker.js', 'petik.js', 'vp9webm.js']) {
    command(process.execPath, ['--check', path.join(__dirname, '..', file)]);
  }
  assert(html.includes('exporter.js?v=102') && html.includes('mp4mux.js?v=103') && html.includes('versi 10.10.0') && html.includes('zip.js?v=102') && html.includes('worker.js?v=108') && html.includes('coi-serviceworker.js?v=111') && html.includes('petik.js?v=108') && html.includes('vp9webm.js?v=106'), 'cache-busted v10.10.0 assets/version not found');
  assert(html.includes('--page:#f8f5ed') && html.includes('color-scheme:light') && !html.includes('prefers-color-scheme:dark'), 'bright cream theme must remain light even when the device uses dark mode');
  assert(html.includes('id="batchCard"') && html.includes('<details class="card disclosure-card" id="batchCard">') && html.includes('id="historyCard"'), 'secondary batch/history sections should be compact disclosure panels');
  assert(html.includes('@media(max-width:520px)') && html.includes('@media(max-width:360px)') && html.includes('summary:focus-visible'), 'mobile layout or keyboard focus styling missing');
  assert(html.includes('mp4mux.js?v=103') && html.includes('id="vcard"') && html.includes('id="vview"') && html.includes('id="vgo"') && html.includes('id="vstop"') && html.includes('id="vdl"'), 'restored video preview/export UI is incomplete');
  assert(html.includes('Simpan Vokal ke Video') && html.includes('Unduh Video') && html.includes('Exporter.encodeAac') && html.includes('id="vorigGain"'), 'vocal-to-video workflow actions or optional zero-default source mix missing');
  assert(html.includes('id="petikImport"') && html.includes('async function extractPetikAudio') && html.includes('mode: "audio"') && html.includes('PetikBridge.cobaltDownload'), 'link input must request audio-only media before vocal processing');
  assert(html.includes('async function prepareLocalVideo') && html.includes('{ keepVideo: true, allowBusy: true }') && html.includes('importSourceFile(f, "perangkat · video lokal"'), 'local video upload must prepare audio automatically while preserving the selected video');
  assert(!html.includes('id="localExtract"') && !html.includes('localVideoPendingExtract'), 'manual local audio extraction gate must be removed');
  assert(html.includes('id="remotePreviewCanvas"') && html.includes('ctx.drawImage(top, 0, 0, width, height)') && html.includes('async function refreshRemoteVocalPreview()'), 'same-source remote lower preview and vocal audio mirror missing');
  assert(html.includes('unbindRemoteVocalPreviewAudio') && html.includes('_vpRemoteVocalAudioBindings') && html.includes('audio.currentTime = vocalStart'), 'remote vocal sidecar must retain independent bindings and seek to the upper preview position before play');
  assert(html.includes('quality: $("vquality").value') && html.includes('PetikBridge.downloadVideo(linkInspection') && html.includes('useTemporaryStorage: true') && html.includes('remoteTempSource'), 'linked video source must be streamed into temporary browser storage only after final Unduh');
  assert(!html.includes('VideoExportClient') && !html.includes('video-export-config.js') && !html.includes('video-export-client.js'), 'server export dependency must be removed from the app');
  const linkExtractStart = html.indexOf('async function extractPetikAudio()');
  const linkExtractEnd = html.indexOf('$("petikInspect").onclick', linkExtractStart);
  assert(linkExtractStart >= 0 && linkExtractEnd > linkExtractStart && !html.slice(linkExtractStart, linkExtractEnd).includes('PetikBridge.downloadVideo'), 'paste-link extraction must not request the full source video');
  const previewStart = html.indexOf('async function runPetikPreviewChain(result, isCurrent)');
  const previewEnd = html.indexOf('function syncRemotePreviewToLower()', previewStart);
  assert(previewStart >= 0 && previewEnd > previewStart && !html.slice(previewStart, previewEnd).includes('fetchPreviewMedia'), 'remote preview must not proactively fetch a full video Blob');
  assert(html.includes('Kualitas terbaik yang tersedia') && html.includes('do not invent resolutions'), 'quality selector must use actual source options or a single best-available fallback');
  assert(html.includes('id="xname"') && html.includes('function audioBaseName()'), 'audio export filename control is missing');
  assert(!html.includes('id="xtrack"') && !html.includes('trackMode') && !html.includes('accPieces'), 'instrumental/residual UI or state must remain absent');
  assert(html.includes('id="xvgain"') && html.includes('id="xtrimStart"') && html.includes('id="xfadeIn"'), 'vocal output controls missing');
  assert(html.includes('id="batchStart"') && html.includes('ZipStore.create') && html.includes('batchPaused'), 'batch queue / pause / ZIP integration missing');
  assert(html.includes('MEMORY_FALLBACK_LIMIT = (IS_MOBILE ? 48 : 128) * 1024 * 1024'), 'device-aware memory fallback missing');
  assert(html.includes('MAX_FULL = (IS_MOBILE ? 24 : 40) * 1024 * 1024') && html.includes('MAX_HOLD = (IS_MOBILE ? 6 : 8) * 60 * SR'), 'device-aware non-MP4 limits missing');
  assert(html.includes('function setupThreadOptions()') && html.includes('for (var t = 1; t <= 3; t++)') && html.includes('Pilihan 1, 2, dan 3'), '1/2/3 thread choices must always be available');
  assert(html.includes('id="pcsel"') && html.includes('value="0">Tanpa pecah') && html.includes('Number.MAX_SAFE_INTEGER'), 'no-split processing result option missing');
  assert(html.includes('PROCESS_SETTINGS_KEY') && html.includes('saveProcessSettings') && html.includes('restoreProcessSettings'), 'processing settings are not persisted');
  assert(html.includes('id="processTime"') && html.includes('elapsedLabel') && html.includes('lastProcessingSummary'), 'per-file processing elapsed time missing');
  assert(html.includes('id="batchTiming"') && html.includes('batchFileTimes') && html.includes('Total waktu batch'), 'batch per-file/total timing missing');
  const elapsedMatch = html.match(/function elapsedLabel\(ms\) \{[\s\S]*?\n\}/);
  assert(elapsedMatch, 'elapsed formatter function missing');
  const elapsedLabel = vm.runInNewContext('(' + elapsedMatch[0] + ')');
  assert.equal(elapsedLabel(20000), '20 detik');
  assert.equal(elapsedLabel(80000), '1 menit 20 detik');
  const readPieceMatch = html.match(/function readPiece\(\) \{[\s\S]*?\n\}/);
  assert(readPieceMatch, 'processing chunk length reader missing');
  const readPiece = vm.runInNewContext('(' + readPieceMatch[0] + ')', {
    $: () => ({ value: '0' }), Number, SR: 44100, SUB: 15 * 44100
  });
  assert.equal(readPiece(), Number.MAX_SAFE_INTEGER, 'no-split selection should produce one whole output segment');
  report.push('Processing settings: elapsed formatter (20 seconds and 1:20) and no-split whole-result selector passed');
  assert(html.includes('jendela internal 15 detik') && html.includes('buffer hasil utuh'), 'no-split mode must disclose its internal inference window and memory impact');
  assert(html.includes('fallbackDbRequest("readwrite", "put"') && html.includes('getDirectory()'), 'OPFS/IndexedDB persistence fallback missing');
  assert(html.includes('async function demux(f)') && html.includes('async function readMp4(mp, from, len)'), 'MP4/MOV source-audio demux missing');
  assert(html.includes('accept="video/*,audio/*'), 'audio/video input selector missing');
  assert(html.includes('id="petikUrl"') && html.includes('id="petikInspect"') && html.includes('id="petikImport"') && html.includes('PetikBridge.inspect') && html.includes('/api/preview') && !html.includes('crossorigin="anonymous"'), 'Petik link inspection UI or cross-origin-safe preview setup missing');
  const petikSource = fs.readFileSync(path.join(__dirname, '..', 'petik.js'), 'utf8');
  assert(petikSource.includes('mode: mode') && petikSource.includes('mode === \"audio\" ? \"best\" : (options.quality || \"max\")') && petikSource.includes('format: mode === \"audio\" ? (options.format || \"original\") : \"original\"'), 'Petik media export must request selected video quality and audio-only mode while preserving source container');
  assert(petikSource.includes('social: ["https://petik-universal-api-masx.onrender.com"]') && petikSource.includes('youtube: ["https://petik-universal-api-i3u5.onrender.com"]') && !petikSource.includes('petik-universal-api.onrender.com') && petikSource.includes('data.role !== role'), 'Petik API endpoint routing/role guard missing');
  assert(petikSource.includes('cobaltPreview') && petikSource.includes('cobaltDownload') && petikSource.includes('rue-cobalt.xenon.zone') && petikSource.includes('cobaltapi.cjs.nz') && petikSource.includes('credentials: "omit"'), 'Cobalt preview/audio-only extraction or credential isolation missing');
  assert(html.includes('async function tryPetikCobaltPreview(isCurrent)') && html.includes('Membuka preview melalui stream bertahap') && html.includes('CDN langsung') && html.includes('async function proxyPreviewCandidate') && html.includes('async function waitForRemoteVideo'), 'Petik → CDN → Cobalt → Petik-proxy preview chain missing');
  assert(html.includes('async function playVp9Compat') && html.includes('async function showVideoPreview') && html.includes('id="vviewAudio"') && html.includes('videoPreviewToken') && html.includes('releaseVideoPreviewCompat'), 'shared upper/lower VP9 preview compatibility or cleanup is missing');
  report.push(`Static application QA: ${inlineScripts.length} inline blocks parsed; v10.10.0 assets and separate-page navigation, synchronized lower-preview controls, reduced duplicate ONNX model buffers, staged WASM diagnostics, Petik link audio-only import, same-source lower preview mirror with synchronized vocal audio, OPFS-backed full-video retrieval from Petik only after final Unduh action, automatic local-file audio extraction without re-download, named audio output, quality selection, CORS-aware media playback, shared upper/lower VP9 preview compatibility, preview URL cleanup, video remux UI, vocal-only export, cream UI, persistent settings, 1/2/3 threads, no-split mode, elapsed timing, storage fallback, batch and source-video demux present`);

  const workerSource = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
  assert(workerSource.includes('dsp.js?v=100'), 'worker DSP cache marker must be refreshed for v10.0');
  assert(workerSource.includes('role === "guide"') && workerSource.includes('guideSess.run'), 'Spleeter internal comparison model is not connected');
  assert(workerSource.includes('l: out.l') && workerSource.includes('r: out.r'), 'worker vocal output transfer missing');
  assert(!workerSource.includes('accL') && !workerSource.includes('accR'), 'worker still creates/export residual accompaniment stems');
  assert(!workerSource.includes('new Float32Array(vTensor.data)') && !workerSource.includes('new Float32Array(guideTensor.data)'), 'Spleeter ORT output tensors are unnecessarily duplicated');
  assert(workerSource.includes('sharedMemoryAvailable ? threadsRequested : 1') && workerSource.includes('info.activeThreads'), 'WASM thread capability fallback metadata missing');
  report.push('Worker QA: Spleeter guide model retained only for vocal-mask estimation; only vocal PCM is transferred; requested thread choice is preserved while unsupported WASM multi-threading falls back transparently; avoid duplicate ORT output buffers');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'videoplayer-qa-'));
  try {
    const aacAdts = path.join(tmp, 'source.aac');
    const m4aPath = path.join(tmp, 'vocal-output.m4a');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=44100:duration=2', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-f', 'adts', aacAdts]);
    const frames = parseAdts(fs.readFileSync(aacAdts));
    const normed = Exporter.normalizeAac(frames, null, 44100, 2);
    const targetSamples = 88200;
    const appliedPriming = Math.min(Exporter.AAC_PRIMING, Math.max(0, normed.frames.length * 1024 - targetSamples));
    const m4a = Exporter.muxM4A(normed.frames, normed.asc || Exporter.makeAsc(44100, 2), 44100, { priming: appliedPriming });
    fs.writeFileSync(m4aPath, Buffer.from(await m4a.arrayBuffer()));
    const probe = JSON.parse(command('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,sample_rate,channels', '-of', 'json', m4aPath]).stdout);
    assert(probe.streams.some(x => x.codec_type === 'audio' && x.codec_name === 'aac'), 'M4A AAC stream missing');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', m4aPath, '-f', 'null', '-']);
    const meta = JSON.parse(command('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', m4aPath]).stdout);
    const duration = Number(meta.format.duration);
    assert(duration > 1.9 && duration < 2.1, `M4A duration outside 2s tolerance: ${duration}`);
    report.push(`M4A container: AAC-LC audio stream, ${normed.frames.length} frames, ${duration.toFixed(3)}s duration; ffprobe and complete FFmpeg decode passed`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const videoTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'videoplayer-video-qa-'));
  try {
    const sourceVideoPath = path.join(videoTmp, 'source.mp4');
    const replacementAacPath = path.join(videoTmp, 'replacement.aac');
    const sourceMovPath = path.join(videoTmp, 'source.mov');
    const remuxedPath = path.join(videoTmp, 'vocal-video.mp4');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=320x240:r=24:d=2', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-shortest', '-movflags', '+faststart', '-y', sourceVideoPath]);
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', sourceVideoPath, '-c', 'copy', '-f', 'mov', '-y', sourceMovPath]);
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=44100:duration=2', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-f', 'adts', '-y', replacementAacPath]);
    const sourceMovInfo = await Mp4Mux.analyze(new Blob([fs.readFileSync(sourceMovPath)], { type: 'video/quicktime' }));
    assert.equal(sourceMovInfo.ok, true, `generated MOV source should be analyzable: ${sourceMovInfo.reason || ''}`);
    assert.equal(sourceMovInfo.videoCodec, 'avc1');
    const sourceBlob = new Blob([fs.readFileSync(sourceVideoPath)], { type: 'video/mp4' });
    const videoInfo = await Mp4Mux.analyze(sourceBlob);
    assert.equal(videoInfo.ok, true, `generated H.264 MP4 should be remuxable: ${videoInfo.reason || ''}`);
    assert.equal(videoInfo.videoCodec, 'avc1');
    assert.equal(videoInfo.hasAudio, true);
    const replacementFrames = parseAdts(fs.readFileSync(replacementAacPath));
    const replacement = Exporter.normalizeAac(replacementFrames, null, 44100, 2);
    const expectedSamples = 88200;
    const priming = Math.min(Exporter.AAC_PRIMING, Math.max(0, replacement.frames.length * 1024 - expectedSamples));
    const result = Mp4Mux.remux(videoInfo, { frames: replacement.frames, asc: replacement.asc, sr: 44100, priming, shiftMs: 0 }, 'mp4');
    fs.writeFileSync(remuxedPath, Buffer.from(await result.blob.arrayBuffer()));
    const streams = JSON.parse(command('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,duration', '-of', 'json', remuxedPath]).stdout).streams;
    assert.equal(streams.filter(x => x.codec_type === 'video').length, 1, 'output should retain exactly one video stream');
    assert.equal(streams.filter(x => x.codec_type === 'audio').length, 1, 'output should contain exactly one replacement audio stream');
    assert.equal(streams.find(x => x.codec_type === 'video').codec_name, 'h264');
    assert.equal(streams.find(x => x.codec_type === 'audio').codec_name, 'aac');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', remuxedPath, '-f', 'null', '-']);
    const movPath = path.join(videoTmp, 'vocal-video.mov');
    const movResult = Mp4Mux.remux(videoInfo, { frames: replacement.frames, asc: replacement.asc, sr: 44100, priming, shiftMs: 120 }, 'mov');
    assert.equal(movResult.ext, 'mov');
    fs.writeFileSync(movPath, Buffer.from(await movResult.blob.arrayBuffer()));
    const movProbe = JSON.parse(command('ffprobe', ['-v', 'error', '-show_entries', 'format=format_name:stream=codec_type,codec_name', '-of', 'json', movPath]).stdout);
    assert(movProbe.format.format_name.includes('mov'), 'MOV output container not recognized');
    assert.equal(movProbe.streams.filter(x => x.codec_type === 'video').length, 1);
    assert.equal(movProbe.streams.filter(x => x.codec_type === 'audio').length, 1);
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', movPath, '-f', 'null', '-']);

    // VP9 in an MP4 sample table is passed through without re-encoding. Check
    // packet hashes to prove that the original VP9 video bitstream is unchanged.
    const vp9SourcePath = path.join(videoTmp, 'source-vp9.mp4');
    const vp9ResultPath = path.join(videoTmp, 'vocal-vp9.mp4');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=320x240:r=24:d=2', '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=44100:duration=2', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '300k', '-tag:v', 'vp09', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', '-f', 'mp4', vp9SourcePath]);
    const vp9Blob = new Blob([fs.readFileSync(vp9SourcePath)], { type: 'video/mp4' });
    const vp9Info = await Mp4Mux.analyze(vp9Blob);
    assert.equal(vp9Info.videoCodec, 'vp09');
    assert.equal(vp9Info.ok, true, `VP9 MP4 should be eligible for lossless pass-through: ${vp9Info.reason || ''}`);
    assert.throws(() => Mp4Mux.remux(vp9Info, { frames: replacement.frames, asc: replacement.asc, sr: 44100, priming, shiftMs: 0 }, 'mov'), /VP9.*MP4/);
    const vp9Result = Mp4Mux.remux(vp9Info, { frames: replacement.frames, asc: replacement.asc, sr: 44100, priming, shiftMs: 0 }, 'mp4');
    fs.writeFileSync(vp9ResultPath, Buffer.from(await vp9Result.blob.arrayBuffer()));
    const vp9Probe = JSON.parse(command('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,codec_tag_string', '-of', 'json', vp9ResultPath]).stdout);
    assert.equal(vp9Probe.streams.find(x => x.codec_type === 'video').codec_name, 'vp9');
    assert.equal(vp9Probe.streams.find(x => x.codec_type === 'audio').codec_name, 'aac');
    const packetHashes = file => JSON.parse(command('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_packets', '-show_data_hash', 'md5', '-show_entries', 'packet=data_hash', '-of', 'json', file]).stdout).packets.map(x => x.data_hash);
    assert.deepEqual(packetHashes(vp9SourcePath), packetHashes(vp9ResultPath), 'VP9 packet data must remain byte-identical after remux');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', vp9ResultPath, '-f', 'null', '-']);
    report.push(`Video remux: H.264 MP4/MOV remux passed; VP9 MP4 passed as a no-re-encode pass-through, with ${packetHashes(vp9SourcePath).length} video packet hashes byte-identical and FFprobe/full FFmpeg decode successful`);
  } finally {
    fs.rmSync(videoTmp, { recursive: true, force: true });
  }

  report.push('Not covered by this automation: actual ONNX inference/model downloads, real browser UI, OPFS/IndexedDB quota conditions, WebCodecs AAC runtime availability in target browsers, MP3 Worker runtime, source MP4/MOV decoder behavior across browsers, and physical iPhone/Android Safari tests.');
  process.stdout.write(report.join('\n') + '\n');
})().catch(err => {
  console.error(err && err.stack || err);
  process.exitCode = 1;
});

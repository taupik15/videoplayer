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
  report.push(`Resampler: 44.1→22.05 kHz = ${oneChunk.length / 2} frames; 1 kHz RMS=${passRms.toFixed(1)}; 15 kHz alias RMS=${stopRms.toFixed(2)}; chunk delta=${diff}`);

  const f = new Float32Array(44100);
  for (let i = 0; i < f.length; i++) f[i] = Math.sin(2 * Math.PI * 15000 * i / 44100);
  const ff = Exporter.resampleFloat(f, 44100, 22050);
  assert.equal(ff.length, 22050);
  const floatRms = Math.sqrt(ff.slice(100, -100).reduce((s, x) => s + x * x, 0) / (ff.length - 200));
  assert(floatRms < 0.002, `float resampler anti-alias test failed: ${floatRms}`);
  const f32 = Exporter.resampleFloat(f, 44100, 32000);
  assert.equal(f32.length, 32000);
  report.push(`Float resampler anti-alias RMS=${floatRms.toFixed(6)}; 32 kHz output frames=${f32.length}`);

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
  report.push('Export pipeline: generated stereo WAV at 22.05 kHz with correct header/data length');

  const wavHeader = new DataView(Exporter.wavHeader(44100, 44100));
  assert.equal(wavHeader.getUint32(24, true), 44100);
  assert.equal(wavHeader.getUint32(40, true), 44100 * 4);
  report.push('WAV header: stereo PCM16, 44.1 kHz, data length validated');

  const flatVocal = new Int16Array(44100 * 2);
  const flatAcc = new Int16Array(44100 * 2);
  for (let i = 0; i < 44100; i++) { flatVocal[i * 2] = flatVocal[i * 2 + 1] = 10000; flatAcc[i * 2] = flatAcc[i * 2 + 1] = 4000; }
  const vocalStem = new Blob([Exporter.wavHeader(44100, 44100), flatVocal], { type: 'audio/wav' });
  const accStem = new Blob([Exporter.wavHeader(44100, 44100), flatAcc], { type: 'audio/wav' });
  let mixedBlob = null;
  await Exporter.run({
    pieces: [{ samples: 44100, getBlob: async () => vocalStem }],
    accPieces: [{ samples: 44100, getBlob: async () => accStem }],
    trackMode: 'mix', vocalGain: 0.5, accGain: 0.25,
    trimStartSamples: 100, trimEndSamples: 200, fadeInSamples: 500, fadeOutSamples: 500,
    segSec: 0, fmt: 'wav', sr: 44100,
    shouldStop: () => false, nameFor: () => 'mix.wav', onFile: blob => { mixedBlob = blob; }
  });
  const mixedBytes = await mixedBlob.arrayBuffer();
  const mixedView = new DataView(mixedBytes);
  assert.equal(mixedView.getUint32(40, true), 43800 * 4, 'trimmed mix duration/header mismatch');
  const mixedPcm = new Int16Array(mixedBytes, 44);
  assert(Math.abs(mixedPcm[22000 * 2] - 6000) <= 2, `stem gain/mix incorrect: ${mixedPcm[22000 * 2]}`);
  assert.equal(mixedPcm[0], 0, 'fade-in should start at silence');
  assert(Math.abs(mixedPcm[mixedPcm.length - 2]) < 30, 'fade-out should approach silence');
  report.push('Stem remix pipeline: vocal + residual mix, independent gain, trim and fade-in/fade-out verified on rendered WAV');

  let originalMixBlob = null;
  await Exporter.run({
    pieces: [{ samples: 44100, getBlob: async () => vocalStem }],
    trackMode: 'vocal', vocalGain: 1, originalGain: 0.5,
    originalRead: async (_from, count) => ({ l: new Float32Array(count).fill(0.25), r: new Float32Array(count).fill(0.25) }),
    segSec: 0, fmt: 'wav', sr: 44100, shouldStop: () => false,
    nameFor: () => 'original-mix.wav', onFile: blob => { originalMixBlob = blob; }
  });
  const originalMixPcm = new Int16Array(await originalMixBlob.arrayBuffer(), 44);
  assert(Math.abs(originalMixPcm[22000 * 2] - 14096) <= 2, `original audio mix gain incorrect: ${originalMixPcm[22000 * 2]}`);
  report.push('Original-source mix: 50% original audio is added to the selected stem at the expected gain');

  const previewResult = await Exporter.preview({
    pieces: [{ samples: 44100, getBlob: async () => vocalStem }],
    accPieces: [{ samples: 44100, getBlob: async () => accStem }],
    trackMode: 'mix', vocalGain: 0.5, accGain: 0.25,
    trimStartSamples: 100, trimEndSamples: 200, fadeInSamples: 500, fadeOutSamples: 500,
    previewSeconds: 0.5
  });
  assert.equal(previewResult.stopped, false);
  assert.equal(previewResult.samples, 22050);
  const previewBytes = await previewResult.blob.arrayBuffer();
  assert.equal(new DataView(previewBytes).getUint32(40, true), 22050 * 4);
  const previewPcm = new Int16Array(previewBytes, 44);
  assert.equal(previewPcm[0], 0, 'preview fade-in should begin at silence');
  assert.equal(previewPcm[1000 * 2], 6000, 'preview gain/mix should be applied after fade-in');
  report.push('Preview renderer: short WAV preview uses the selected stem mix and trim/gain settings without downloading');

  const zipBlob = await ZipStore.create([
    { name: 'one.txt', blob: new Blob(['alpha'], { type: 'text/plain' }) },
    { name: 'folder/two.txt', blob: new Blob(['beta'], { type: 'text/plain' }) }
  ]);
  const zipPath = path.join(os.tmpdir(), `videoplayer-zip-${process.pid}.zip`);
  try {
    fs.writeFileSync(zipPath, Buffer.from(await zipBlob.arrayBuffer()));
    command('unzip', ['-t', zipPath]);
    assert.equal(command('unzip', ['-p', zipPath, 'one.txt']).stdout, 'alpha');
    assert.equal(command('unzip', ['-p', zipPath, 'folder/two.txt']).stdout, 'beta');
  } finally { try { fs.rmSync(zipPath, { force: true }); } catch {} }
  report.push('Batch ZIP writer: stored entries, CRC32, central directory and nested filenames passed unzip integrity/content checks');

  const adts = Uint8Array.of(0xff, 0xf1, 0x50, 0x80, 0x01, 0x9f, 0xfc, 1, 2, 3, 4, 5);
  const norm = Exporter.normalizeAac([adts], null, 44100, 2);
  assert.equal(norm.frames.length, 1);
  assert.equal(norm.frames[0].length, 5, 'ADTS header should be removed');
  assert.deepEqual(Array.from(norm.asc), [0x12, 0x10]);
  report.push('AAC normalizer: ADTS header stripped; AAC-LC ASC validated');

  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const inlineScripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(x => x[1]);
  assert(inlineScripts.length >= 2, 'expected inline bootstrap and app scripts');
  for (const script of inlineScripts) new vm.Script(script);
  for (const file of ['dsp.js', 'exporter.js', 'mp4mux.js', 'worker.js', 'encoder.js', 'zip.js']) {
    command(process.execPath, ['--check', path.join(__dirname, '..', file)]);
  }
  assert(html.includes('exporter.js?v=60') && html.includes('versi 6.0') && html.includes('zip.js?v=60'), 'cache-busted v6.0 assets/version not found');
  assert(html.includes('await clearStore();') && html.includes('modelUsed = ""'), 'file-change reset path missing');
  assert(html.includes('Model tidak akan dimuat ke Worker') && html.includes('AbortController'), 'model integrity/cancellation guard missing');
  assert(html.includes('MEMORY_FALLBACK_LIMIT = 128 * 1024 * 1024') && html.includes('fallbackDbRequest("readwrite", "put"'), 'bounded storage fallback missing');
  assert(html.includes('id=\"xtrack\"') && html.includes('id=\"xtrimStart\"') && html.includes('id=\"xfadeIn\"'), 'audio editing controls missing');
  assert(html.includes('id=\"batchStart\"') && html.includes('ZipStore.create') && html.includes('batchPaused'), 'batch queue / pause / ZIP integration missing');
  const workerSource = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
  assert(workerSource.includes('accL: out.accL') && workerSource.includes('accL[q] = (src >= 0 && src < L.length ? L[src] : 0) - outL[q]'), 'worker residual stem transfer/formula missing');
  report.push(`HTML/JavaScript syntax: ${inlineScripts.length} inline script blocks parsed; v6.0 assets, dual-stem, audio edit, batch, state reset, integrity and cancellation guards present`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'videoplayer-qa-'));
  try {
    const sampleMp4 = path.join(tmp, 'source.mp4');
    const aacAdts = path.join(tmp, 'new-audio.aac');
    const remuxed = path.join(tmp, 'remuxed.mp4');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart', '-shortest', sampleMp4]);
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=44100:duration=2', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-f', 'adts', aacAdts]);
    const src = new File([fs.readFileSync(sampleMp4)], 'source.mp4', { type: 'video/mp4' });
    const info = await Mp4Mux.analyze(src);
    assert.equal(info.ok, true, info.reason || 'MP4 analyzer rejected generated MP4');
    assert.equal(info.videoCodec, 'avc1');
    assert.equal(info.hasAudio, true);
    const frames = parseAdts(fs.readFileSync(aacAdts));
    const inputFrames = 88200;
    const appliedPriming = Math.min(Exporter.AAC_PRIMING, Math.max(0, frames.length * 1024 - inputFrames));
    const m4a = Exporter.muxM4A(frames, Exporter.makeAsc(44100, 2), 44100, { priming: appliedPriming });
    const m4aPath = path.join(tmp, 'audio-only.m4a');
    fs.writeFileSync(m4aPath, Buffer.from(await m4a.arrayBuffer()));
    const m4aProbe = JSON.parse(command('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,sample_rate,channels', '-of', 'json', m4aPath]).stdout);
    assert(m4aProbe.streams.some(x => x.codec_type === 'audio' && x.codec_name === 'aac'), 'M4A AAC stream missing');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', m4aPath, '-f', 'null', '-']);
    const m4aMeta = JSON.parse(command('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', m4aPath]).stdout);
    const m4aDuration = Number(m4aMeta.format.duration);
    assert(m4aDuration > 1.9 && m4aDuration < 2.1, `M4A duration outside 2s tolerance: ${m4aDuration}`);
    report.push(`M4A integration: ${frames.length} raw AAC frames; applied priming=${appliedPriming} samples (requested=${Exporter.AAC_PRIMING}); duration=${m4aDuration.toFixed(3)}s; ffprobe AAC stream and full decode passed`);

    const muxed = Mp4Mux.remux(info, { frames, asc: Exporter.makeAsc(44100, 2), sr: 44100, priming: appliedPriming, shiftMs: 0 }, 'mp4');
    fs.writeFileSync(remuxed, Buffer.from(await muxed.blob.arrayBuffer()));
    const probe = JSON.parse(command('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,sample_rate,channels', '-of', 'json', remuxed]).stdout);
    const streams = probe.streams || [];
    assert(streams.some(x => x.codec_type === 'video' && x.codec_name === 'h264'), 'remuxed video stream missing');
    assert(streams.some(x => x.codec_type === 'audio' && x.codec_name === 'aac'), 'remuxed AAC stream missing');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', remuxed, '-f', 'null', '-']);
    report.push(`MP4 integration: ${info.videoCodec}/${info.videoCodec === 'avc1' ? 'H.264' : 'video'} source analyzed; ${frames.length} AAC frames remuxed; ffprobe streams=${streams.map(x => x.codec_type + ':' + x.codec_name).join(', ')}; full decode passed`);

    const moovTail = path.join(tmp, 'moov-at-end.mp4');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=1', '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=44100:duration=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-shortest', moovTail]);
    const tailInfo = await Mp4Mux.analyze(new File([fs.readFileSync(moovTail)], 'moov-at-end.mp4', { type: 'video/mp4' }));
    assert.equal(tailInfo.ok, true, tailInfo.reason || 'MP4 with moov at end rejected');
    report.push('MP4 layout: moov-at-end input parsed successfully');

    const videoOnly = path.join(tmp, 'video-only.mp4');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', videoOnly]);
    const videoOnlyInfo = await Mp4Mux.analyze(new File([fs.readFileSync(videoOnly)], 'video-only.mp4', { type: 'video/mp4' }));
    assert.equal(videoOnlyInfo.ok, true, videoOnlyInfo.reason || 'video-only MP4 should be eligible for new audio track');
    assert.equal(videoOnlyInfo.hasAudio, false);
    report.push('MP4 source without audio: accepted for adding a new AAC track');

    const fragmented = path.join(tmp, 'fragmented.mp4');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', 'frag_keyframe+empty_moov', fragmented]);
    const fragmentedInfo = await Mp4Mux.analyze(new File([fs.readFileSync(fragmented)], 'fragmented.mp4', { type: 'video/mp4' }));
    assert.equal(fragmentedInfo.ok, false);
    assert.match(fragmentedInfo.reason, /terfragmentasi/);
    report.push('Fragmented MP4: rejected with the documented unsupported-format reason');

    const movSource = path.join(tmp, 'source.mov');
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', sampleMp4, '-c', 'copy', '-f', 'mov', movSource]);
    const movInfo = await Mp4Mux.analyze(new File([fs.readFileSync(movSource)], 'source.mov', { type: 'video/quicktime' }));
    assert.equal(movInfo.ok, true, movInfo.reason || 'H.264 MOV rejected');
    const movOut = Mp4Mux.remux(movInfo, { frames, asc: Exporter.makeAsc(44100, 2), sr: 44100, priming: appliedPriming, shiftMs: 0 }, 'mov');
    const movOutPath = path.join(tmp, 'remuxed.mov');
    fs.writeFileSync(movOutPath, Buffer.from(await movOut.blob.arrayBuffer()));
    command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', movOutPath, '-f', 'null', '-']);
    report.push('MOV integration: H.264 MOV + replacement AAC remux decoded successfully');

    const malformed = new File([Uint8Array.of(0, 0, 1, 0, 102, 116, 121, 112, 0)], 'broken.mp4', { type: 'video/mp4' });
    await assert.rejects(() => Mp4Mux.analyze(malformed), /Ukuran box MP4 tidak valid|terpotong/);
    report.push('MP4 validation: malformed top-level box rejected cleanly');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  report.push('Runtime limits: browser UI, model downloads/inference, IndexedDB/OPFS fallback, WebCodecs AAC behavior, iOS Safari and iPhone download UI are not exercised by this Node/FFmpeg harness.');
  process.stdout.write(report.join('\n') + '\n');
})().catch(err => {
  console.error(err && err.stack || err);
  process.exitCode = 1;
});

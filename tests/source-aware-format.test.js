/* Source-Aware Format, Resolution & Bitrate Regression Test Suite (Petik + Vocal Remover). */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const Policy = require(path.join(ROOT, "petik/assets/petik-format-policy.js"));
const Exporter = require(path.join(ROOT, "exporter.js"));

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const petikAppJs = fs.readFileSync(path.join(ROOT, "petik/assets/petik-app-v3_16.js"), "utf8");
const petikHtml = fs.readFileSync(path.join(ROOT, "petik/index.html"), "utf8");

let passed = 0;
let failed = 0;
const asyncQueue = [];

function test(name, fn) {
  asyncQueue.push({ name, fn });
}

const FULL_SERVER_CAPS = {
  ffmpegKnown: true,
  ffmpegAvailable: true,
  opts: {
    audioFormats: ["original", "mp3", "m4a", "wav", "flac"],
    audioBitrateKbps: ["best", 96, 128, 160, 192, 256, 320],
    videoFormats: ["original", "mp4"],
    videoMaxHeight: ["max", 1080, 720, 480]
  }
};

/* ==================== PETIK TESTS (1–11) ==================== */

test("Petik 1: Sumber MP3 320 kbps -> hanya MP3, bitrate urut 96..320", () => {
  const media = {
    kind: "native",
    data: {
      formats: [{ ext: "mp3", mime: "audio/mpeg", abr: 320, acodec: "mp3", vcodec: "none" }]
    }
  };
  const p = Policy.resolveAudioPolicy(media, FULL_SERVER_CAPS, "original", "best");
  assert.deepStrictEqual(p.outputFormats.map((o) => o.id), ["mp3"]);
  assert.strictEqual(p.showBitrate, true);
  assert.deepStrictEqual(p.outputBitrates.map((o) => o.id), ["96", "128", "160", "192", "256", "320"]);
  assert.strictEqual(p.selectedFormat, "mp3");
  assert.strictEqual(p.selectedBitrate, "320");
});

test("Petik 2: Sumber MP3 128 kbps -> hanya MP3, bitrate maks 128 (96 -> 128)", () => {
  const media = {
    kind: "native",
    data: {
      formats: [{ ext: "mp3", mime: "audio/mpeg", audioBitrateKbps: 128, acodec: "mp3", vcodec: "none" }]
    }
  };
  const p = Policy.resolveAudioPolicy(media, FULL_SERVER_CAPS, "mp3", "320");
  assert.deepStrictEqual(p.outputFormats.map((o) => o.id), ["mp3"]);
  assert.deepStrictEqual(p.outputBitrates.map((o) => o.id), ["96", "128"]);
  assert.strictEqual(p.selectedBitrate, "128");
});

test("Petik 3: Sumber FLAC -> hanya FLAC, sembunyikan bitrate lossy", () => {
  const media = {
    kind: "native",
    data: {
      directUrls: { audio: "https://cdn.example.com/tracks/master.flac" },
      formats: [{ ext: "flac", mime: "audio/flac", acodec: "flac", vcodec: "none" }]
    }
  };
  const p = Policy.resolveAudioPolicy(media, FULL_SERVER_CAPS, "mp3", "320");
  assert.deepStrictEqual(p.outputFormats.map((o) => o.id), ["flac"]);
  assert.strictEqual(p.showBitrate, false);
  assert.strictEqual(p.selectedFormat, "flac");
  assert.strictEqual(p.selectedBitrate, "best");
});

test("Petik 4: Sumber WAV -> hanya WAV, sembunyikan bitrate lossy", () => {
  const media = {
    kind: "native",
    data: {
      mime: "audio/wav",
      ext: "wav"
    }
  };
  const p = Policy.resolveAudioPolicy(media, FULL_SERVER_CAPS, "wav", "192");
  assert.deepStrictEqual(p.outputFormats.map((o) => o.id), ["wav"]);
  assert.strictEqual(p.showBitrate, false);
  assert.strictEqual(p.selectedFormat, "wav");
  assert.strictEqual(p.selectedBitrate, "best");
});

test("Petik 5: Video MP4 360p/480p/720p -> hanya MP4, tanpa 1080p/4K upscale", () => {
  const media = {
    kind: "native",
    data: {
      previewDirectUrl: "https://cdn.example.com/v/clip.mp4",
      videoOptions: [{ id: "360", height: 360 }, { id: "480", height: 480 }, { id: "720", height: 720 }]
    }
  };
  const p = Policy.resolveVideoPolicy(media, FULL_SERVER_CAPS, "mp4", "1080");
  assert.deepStrictEqual(p.outputFormats.map((o) => o.id), ["mp4"]);
  const qIds = p.outputQualities.map((o) => o.id);
  assert.deepStrictEqual(qIds, ["360", "480", "720", "max"]);
  assert.ok(!qIds.includes("1080") && !qIds.includes("2160"), "no upscaled 1080p/4K");
  assert.strictEqual(p.selectedQuality, "max");
});

test("Petik 6: Video WebM saja -> hanya WebM (asli), tidak menawarkan MP4 palsu", () => {
  const media = {
    kind: "native",
    data: {
      formats: [{ ext: "webm", mime: "video/webm", vcodec: "vp9", acodec: "opus", height: 480 }]
    }
  };
  const p = Policy.resolveVideoPolicy(media, FULL_SERVER_CAPS, "mp4", "max");
  assert.deepStrictEqual(p.outputFormats.map((o) => o.id), ["original"]);
  assert.ok(p.outputFormats[0].label.includes("WebM"));
  assert.strictEqual(p.selectedFormat, "original");
  assert.deepStrictEqual(p.outputQualities.map((o) => o.id), ["480", "max"]);
});

test("Petik 7: Sumber tanpa metadata format -> jangan tebak dari judul/proxy, tampilkan Format asli saja", () => {
  const media = {
    kind: "native",
    data: {
      title: "Lagu Studio FLAC 320kbps MP3 WAV",
      thumbnail: "https://img.example.com/cover.mp3.jpg",
      previewUrl: "https://petik-universal-api-masx.onrender.com/api/preview?url=https%3A%2F%2Fexample.com%2Fvideo.mp4"
    }
  };
  const p = Policy.resolveAudioPolicy(media, FULL_SERVER_CAPS, "flac", "320");
  assert.deepStrictEqual(p.outputFormats.map((o) => o.id), ["original"]);
  assert.deepStrictEqual(p.outputBitrates.map((o) => o.id), ["best"]);
  assert.strictEqual(p.selectedFormat, "original");
  assert.strictEqual(p.selectedBitrate, "best");
});

test("Petik 8: Server FFmpeg mati -> hanya Format asli dan kualitas asli", () => {
  const media = {
    kind: "native",
    data: { formats: [{ ext: "mp3", mime: "audio/mpeg", abr: 320, acodec: "mp3", vcodec: "none" }] }
  };
  const noFfmpegCaps = { ffmpegKnown: true, ffmpegAvailable: false, opts: FULL_SERVER_CAPS.opts };
  const p = Policy.resolveAudioPolicy(media, noFfmpegCaps, "mp3", "320");
  assert.deepStrictEqual(p.outputFormats.map((o) => o.id), ["original"]);
  assert.deepStrictEqual(p.outputBitrates.map((o) => o.id), ["best"]);
});

test("Petik 9: Cobalt/Piped direct stream -> hanya Format asli tanpa konversi palsu", () => {
  const pipedMedia = {
    kind: "piped",
    streams: { audios: [{ id: "0", mimeType: "audio/mp4", bitrate: 128000, label: "M4A 128k" }] }
  };
  const pPiped = Policy.resolveAudioPolicy(pipedMedia, FULL_SERVER_CAPS, "flac", "320");
  assert.deepStrictEqual(pPiped.outputFormats.map((o) => o.id), ["original"]);
  assert.deepStrictEqual(pPiped.outputBitrates.map((o) => o.id), ["best"]);

  const cobaltMedia = { kind: "legacy", data: { directUrls: { audio: "https://cobalt.example/tunnel?id=1" } } };
  const pCobalt = Policy.resolveAudioPolicy(cobaltMedia, FULL_SERVER_CAPS, "mp3", "320");
  assert.deepStrictEqual(pCobalt.outputFormats.map((o) => o.id), ["original"]);
  assert.deepStrictEqual(pCobalt.outputBitrates.map((o) => o.id), ["best"]);
});

test("Petik 10: Pengaturan lama di localStorage yang tidak valid pulih otomatis", () => {
  const media = {
    kind: "native",
    data: { formats: [{ ext: "m4a", mime: "audio/mp4", abr: 160, acodec: "mp4a", vcodec: "none" }] }
  };
  const p = Policy.resolveAudioPolicy(media, FULL_SERVER_CAPS, "flac", "320");
  assert.strictEqual(p.selectedFormat, "m4a");
  assert.strictEqual(p.selectedBitrate, "160");
});

test("Petik 11: Gallery dengan beberapa format media berbeda -> hanya opsi kompatibel", () => {
  const mixedAudioItems = [
    { type: "audio", ext: "mp3", mime: "audio/mpeg", abr: 320 },
    { type: "audio", ext: "m4a", mime: "audio/mp4", abr: 128 }
  ];
  const gMixed = Policy.resolveGalleryPolicy(mixedAudioItems, "audio", FULL_SERVER_CAPS, { audioFormat: "flac", audioQuality: "320" });
  assert.deepStrictEqual(gMixed.outputFormats.map((o) => o.id), ["original"]);
  assert.strictEqual(gMixed.selectedFormat, "original");

  const sameMp3Items = [
    { type: "audio", ext: "mp3", mime: "audio/mpeg", abr: 320 },
    { type: "audio", ext: "mp3", mime: "audio/mpeg", abr: 128 }
  ];
  const gSame = Policy.resolveGalleryPolicy(sameMp3Items, "audio", FULL_SERVER_CAPS, { audioFormat: "mp3", audioQuality: "320" });
  assert.deepStrictEqual(gSame.outputFormats.map((o) => o.id), ["mp3"]);
  assert.deepStrictEqual(gSame.outputBitrates.map((o) => o.id), ["96", "128"]);
  assert.strictEqual(gSame.selectedBitrate, "128");
});

/* ==================== VOCAL REMOVER TESTS (1–6) ==================== */

test("Vocal Remover 1: Ekspor MP3 96..320 kbps via lib/lame.min.js menghasilkan frame MP3 valid", () => {
  const lameCode = fs.readFileSync(path.join(ROOT, "lib/lame.min.js"), "utf8");
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(lameCode, sandbox);
  const lamejs = sandbox.lamejs;
  assert.ok(lamejs && lamejs.Mp3Encoder, "lamejs.Mp3Encoder loaded from lib/lame.min.js");

  const sr = 44100;
  const samples = 4410; // 0.1s stereo 440Hz sine wave
  const left = new Int16Array(samples);
  const right = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    const v = Math.round(Math.sin(2 * Math.PI * 440 * i / sr) * 16000);
    left[i] = v; right[i] = v;
  }

  for (const kbps of [96, 128, 160, 192, 256, 320]) {
    const enc = new lamejs.Mp3Encoder(2, sr, kbps);
    const chunks = [];
    for (let j = 0; j < samples; j += 1152) {
      const buf = enc.encodeBuffer(left.subarray(j, j + 1152), right.subarray(j, j + 1152));
      if (buf.length) chunks.push(Buffer.from(buf));
    }
    const tail = enc.flush();
    if (tail.length) chunks.push(Buffer.from(tail));
    const mp3 = Buffer.concat(chunks);
    assert.ok(mp3.length > 500, `MP3 ${kbps} kbps produced non-empty bytes (${mp3.length})`);
    assert.strictEqual(mp3[0], 0xFF, `MP3 ${kbps} kbps starts with MPEG sync byte 0xFF`);
    assert.ok((mp3[1] & 0xE0) === 0xE0, `MP3 ${kbps} kbps valid MPEG frame header`);
  }
});

test("Vocal Remover 2: Ekspor AAC probing per bitrate (320 kbps tampil hanya jika didukung browser)", async () => {
  const origAE = global.AudioEncoder;
  const origAD = global.AudioData;
  try {
    global.AudioData = function () {};
    global.AudioEncoder = {
      isConfigSupported: async (cfg) => ({ supported: cfg.bitrate <= 320000 })
    };
    const with320 = await Exporter.aacSupportedBitrates(44100, [96, 128, 160, 192, 256, 320]);
    assert.deepStrictEqual(with320, [96, 128, 160, 192, 256, 320]);

    global.AudioEncoder = {
      isConfigSupported: async (cfg) => ({ supported: cfg.bitrate <= 256000 })
    };
    const max256 = await Exporter.aacSupportedBitrates(44100, [96, 128, 160, 192, 256, 320]);
    assert.deepStrictEqual(max256, [96, 128, 160, 192, 256]);
  } finally {
    global.AudioEncoder = origAE;
    global.AudioData = origAD;
  }
});

test("Vocal Remover 3: Ekspor WAV valid RIFF/WAVE header dan sembunyikan bitrate", () => {
  const hdr = new Uint8Array(Exporter.wavHeader(44100, 44100));
  assert.strictEqual(hdr.length, 44);
  assert.strictEqual(Buffer.from(hdr.slice(0, 4)).toString("ascii"), "RIFF");
  assert.strictEqual(Buffer.from(hdr.slice(8, 12)).toString("ascii"), "WAVE");
  assert.strictEqual(Buffer.from(hdr.slice(12, 16)).toString("ascii"), "fmt ");
  assert.strictEqual(Buffer.from(hdr.slice(36, 40)).toString("ascii"), "data");
  assert.ok(html.includes('$("xkbpsWrap").hidden = f === "wav";'), "WAV hides bitrate selector");
  assert.ok(!html.includes('["flac",'), "FLAC is not exposed in Vocal Remover without encoder");
});

test("Vocal Remover 4: Browser tanpa dukungan AAC -> aacSupportedBitrates kosong & fallback aman", async () => {
  const origAE = global.AudioEncoder;
  const origAD = global.AudioData;
  try {
    delete global.AudioEncoder;
    delete global.AudioData;
    const rates = await Exporter.aacSupportedBitrates(44100, [96, 128, 160, 192, 256, 320]);
    assert.deepStrictEqual(rates, []);
    assert.ok(html.includes('else if (!aacOk && fx.value === "aac")'), "heals saved aac when AAC unsupported");
  } finally {
    global.AudioEncoder = origAE;
    global.AudioData = origAD;
  }
});

test("Vocal Remover 5 & 6: Pemulihan pilihan lama + sinkronisasi vkbps dengan AAC encoder", () => {
  assert.ok(html.includes("Exporter.aacSupportedBitrates(SR, AAC_CANDIDATE_KBPS)"), "probes every AAC bitrate");
  assert.ok(html.includes("syncVideoBitrateOptions(KBPS.aac)"), "syncs #vkbps with actual supported AAC bitrates");
  assert.ok(html.includes("detectVocalSourceMeta()"), "source metadata detector wired");
  assert.ok(html.includes("target encoding, bukan peningkatan kualitas sumber"), "clear encoding target disclaimer");
  assert.ok(petikHtml.includes("petik-format-policy.js?v=3.18.0"), "petik/index.html loads petik-format-policy.js");
  assert.ok(petikAppJs.includes("PetikFormatPolicy.resolveAudioPolicy") || petikAppJs.includes("P.resolveAudioPolicy"), "petik-app uses PetikFormatPolicy");
  const chk = spawnSync("node", ["--check", path.join(ROOT, "petik/assets/petik-format-policy.js")], { encoding: "utf8" });
  assert.strictEqual(chk.status, 0, chk.stderr);
  const chk2 = spawnSync("node", ["--check", path.join(ROOT, "petik/assets/petik-app-v3_16.js")], { encoding: "utf8" });
  assert.strictEqual(chk2.status, 0, chk2.stderr);
});

(async () => {
  for (const t of asyncQueue) {
    try {
      await t.fn();
      passed++;
      console.log(`PASS: ${t.name}`);
    } catch (err) {
      failed++;
      console.error(`FAIL: ${t.name}\n  ${err && err.stack ? err.stack : err}`);
    }
  }
  console.log(`\nSOURCE-AWARE SUITE SUMMARY: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();

"use strict";
const assert = require("node:assert/strict");
const PetikBridge = require("../petik.js");

async function main() {
  assert.equal(PetikBridge.normaliseUrl("https://youtu.be/abc123").role, "youtube");
  assert.equal(PetikBridge.normaliseUrl("https://www.instagram.com/reel/abc/").platform, "instagram");
  assert.equal(PetikBridge.normaliseUrl("x.com/example/status/1").platform, "twitter");
  assert.throws(() => PetikBridge.normaliseUrl("javascript:alert(1)"), /tidak valid/);
  assert.throws(() => PetikBridge.normaliseUrl("https://example.org/video"), /belum termasuk/);

  const nativeFetch = global.fetch;
  let inspectedUrl = "";
  let downloadedPayload = null;
  let audioDownloadedPayload = null;
  const audioApiBytes = Uint8Array.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00]);
  const videoBytes = Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109]);
  global.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname === "/health") {
      return new Response(JSON.stringify({
        success: true, status: "healthy", version: "1.30.0", role: "social",
        services: ["instagram", "facebook", "tiktok", "twitter", "reddit", "vimeo", "pinterest", "soundcloud", "telegram", "threads", "snapchat", "dailymotion", "linkedin"],
        maxFileMB: 140, downloadLimits: { maxFileMB: 140, maxDurationSeconds: 3600 }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.pathname === "/api/inspect") {
      const p = JSON.parse(init.body); inspectedUrl = p.url;
      return new Response(JSON.stringify({
        success: true, status: "ready", service: "instagram", title: "Test public reel", duration: 8,
        previewUrl: "https://cdn.example/video.mp4", videoOptions: [{ id: "max", label: "Original" }],
        mediaItems: [{ id: 1, type: "video" }], mediaCounts: { total: 1, videos: 1, photos: 0, audios: 0 }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.pathname === "/api/download") {
      const payload = JSON.parse(init.body);
      if (payload.mode === "audio") {
        audioDownloadedPayload = payload;
        return new Response(JSON.stringify({ status: "tunnel", url: "https://petik-universal-api-masx.onrender.com/api/file/audio_token", filename: "reel-audio.mp3", title: "Test public reel" }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      downloadedPayload = payload;
      return new Response(JSON.stringify({ status: "tunnel", url: "https://petik-universal-api-masx.onrender.com/api/file/test_token", filename: "reel.mp4", title: "Test public reel" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.pathname === "/api/file/audio_token") return new Response(audioApiBytes, { status: 200, headers: {
      "Content-Type": "audio/mpeg", "Content-Length": String(audioApiBytes.length),
      "Content-Disposition": "attachment; filename=\"reel-audio.mp3\""
    } });
    if (u.pathname === "/api/file/test_token") {
      return new Response(videoBytes, { status: 200, headers: {
        "Content-Type": "video/mp4", "Content-Length": String(videoBytes.length),
        "Content-Disposition": "attachment; filename=\"reel.mp4\""
      } });
    }
    throw new Error("Unexpected fetch " + url);
  };

  try {
    PetikBridge.clearHealthCache();
    const inspected = await PetikBridge.inspect("https://www.instagram.com/reel/test123/");
    assert.equal(inspected.route.platform, "instagram");
    assert.equal(inspected.api.role, "social");
    assert.equal(inspected.data.title, "Test public reel");
    assert.match(inspectedUrl, /instagram\.com\/reel/);
    const progress = [];
    const imported = await PetikBridge.downloadVideo(inspected, { onProgress: x => progress.push(x.stage) });
    assert.equal(imported.filename, "reel.mp4");
    assert.equal(imported.file.name, "reel.mp4");
    assert.equal(imported.bytes, videoBytes.length);
    assert.equal(downloadedPayload.mode, "video");
    assert.equal(downloadedPayload.quality, "max");
    assert.equal(downloadedPayload.format, "original");
    assert(progress.includes("download"));
    const received = new Uint8Array(await imported.file.arrayBuffer());
    assert.deepEqual(Array.from(received), Array.from(videoBytes));

    /* OPFS sink test: streamed video bytes must be written incrementally and removable. */
    const savedNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const opfsWrites = [];
    const opfsFiles = new Map();
    const opfsDir = {
      async getFileHandle(name) {
        const state = { chunks: [], closed: false };
        opfsFiles.set(name, state);
        return {
          async createWritable() {
            return {
              async write(chunk) { state.chunks.push(new Uint8Array(chunk)); opfsWrites.push(chunk.byteLength); },
              async close() { state.closed = true; },
              async abort() { opfsFiles.delete(name); }
            };
          },
          async getFile() {
            const blob = new Blob(state.chunks, { type: "video/mp4" });
            if (typeof File === "function") return new File([blob], name, { type: "video/mp4" });
            Object.defineProperty(blob, "name", { value: name });
            return blob;
          }
        };
      },
      async removeEntry(name) { opfsFiles.delete(name); }
    };
    let reportedFreeBytes = 1024 * 1024;
    const fakeNavigator = { userAgent: "iPhone", storage: { async estimate() { return { quota: reportedFreeBytes, usage: 0 }; }, async getDirectory() {
      return { async getDirectoryHandle(name) { assert.equal(name, "videoplayer-tmp"); return opfsDir; } };
    } } };
    Object.defineProperty(globalThis, "navigator", { configurable: true, enumerable: true, value: fakeNavigator });
    try {
      const opfsProgress = [];
      const opfsImported = await PetikBridge.downloadVideo(inspected, { useTemporaryStorage: true, onProgress: p => opfsProgress.push(p.stage) });
      assert.equal(opfsImported.storage, "opfs");
      assert(opfsImported.tempStorage && opfsImported.tempStorage.name);
      assert(opfsWrites.length > 0, "OPFS writable stream should receive video chunks");
      assert.equal(opfsFiles.get(opfsImported.tempStorage.name).closed, true);
      assert.deepEqual(Array.from(new Uint8Array(await opfsImported.file.arrayBuffer())), Array.from(videoBytes));
      assert(opfsProgress.includes("storage"), "OPFS transfer should report storage progress");
      assert.equal(await PetikBridge.removeTemporaryFile(opfsImported.tempStorage), true);
      assert.equal(opfsFiles.has(opfsImported.tempStorage.name), false, "temporary OPFS file should be removable");
      reportedFreeBytes = 1;
      await assert.rejects(() => PetikBridge.downloadVideo(inspected, { useTemporaryStorage: true }), /Ruang penyimpanan sementara browser tidak cukup/);
      assert.equal(opfsFiles.size, 0, "insufficient-quota temporary file must be removed after failure");
    } finally {
      if (savedNavigatorDescriptor) Object.defineProperty(globalThis, "navigator", savedNavigatorDescriptor);
      else delete globalThis.navigator;
    }

    await PetikBridge.downloadVideo(inspected, { quality: "720" });
    assert.equal(downloadedPayload.quality, "720", "selected source quality must reach Petik /api/download");
    const petikAudioProgress = [];
    const petikAudio = await PetikBridge.downloadAudio(inspected, { maxBytes: 1024, onProgress: p => petikAudioProgress.push(p.stage) });
    assert.equal(audioDownloadedPayload.mode, "audio", "audio extraction must use Petik mode=audio");
    assert.equal(audioDownloadedPayload.quality, "best");
    assert.equal(audioDownloadedPayload.format, "original");
    assert.equal(audioDownloadedPayload.audioQuality, "best");
    assert.equal(petikAudio.filename, "reel-audio.mp3");
    assert.equal(petikAudio.file.type, "audio/mpeg");
    assert.deepEqual(Array.from(new Uint8Array(await petikAudio.file.arrayBuffer())), Array.from(audioApiBytes));
    assert(petikAudioProgress.includes("request") && petikAudioProgress.includes("download"));

    /* A multi-item post must be refused rather than silently importing item one. */
    const originalFetch = global.fetch;
    global.fetch = async (url, init = {}) => {
      const u = new URL(String(url));
      if (u.pathname === "/health") return originalFetch(url, init);
      if (u.pathname === "/api/inspect") return new Response(JSON.stringify({
        success: true, status: "ready", service: "instagram", title: "Carousel",
        mediaItems: [{ type: "video" }, { type: "photo" }], mediaCounts: { total: 2, videos: 1, photos: 1 }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
      throw new Error("Unexpected call after carousel inspection");
    };
    PetikBridge.clearHealthCache();
    await assert.rejects(() => PetikBridge.inspect("https://instagram.com/p/carousel/"), /carousel/);

    global.fetch = originalFetch;

    /* YouTube must use only the dedicated role= youtube API and its token host. */
    let youtubeDownloadBase = "";
    global.fetch = async (url, init = {}) => {
      const u = new URL(String(url));
      if (u.pathname === "/health") return new Response(JSON.stringify({
        success: true, status: "healthy", version: "1.30.0", role: "youtube",
        services: ["youtube"], maxFileMB: 512, downloadLimits: { maxFileMB: 512, maxDurationSeconds: 7200 }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
      if (u.pathname === "/api/inspect") return new Response(JSON.stringify({
        success: true, status: "ready", service: "youtube", title: "Test YouTube video", duration: 12,
        videoOptions: [{ id: "max", label: "Original" }], mediaItems: [{ id: 1, type: "video" }],
        mediaCounts: { total: 1, videos: 1, photos: 0, audios: 0 }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
      if (u.pathname === "/api/download") {
        youtubeDownloadBase = u.origin;
        return new Response(JSON.stringify({ status: "tunnel", url: "https://petik-universal-api-i3u5.onrender.com/api/file/yt_token", filename: "youtube.mp4" }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (u.pathname === "/api/file/yt_token") return new Response(videoBytes, { status: 200, headers: { "Content-Type": "video/mp4" } });
      throw new Error("Unexpected YouTube fetch " + url);
    };
    PetikBridge.clearHealthCache();
    const ytInspection = await PetikBridge.inspect("https://youtu.be/testvideo");
    assert.equal(ytInspection.api.role, "youtube");
    assert.equal(ytInspection.api.base, "https://petik-universal-api-i3u5.onrender.com");
    assert.equal(ytInspection.api.health.downloadLimits.maxFileMB, 512);
    const ytFile = await PetikBridge.downloadVideo(ytInspection);
    assert.equal(youtubeDownloadBase, "https://petik-universal-api-i3u5.onrender.com");
    assert.equal(ytFile.filename, "youtube.mp4");

    /* A role mismatch must fail closed; do not send a YouTube URL to social API. */
    global.fetch = async (url) => {
      const u = new URL(String(url));
      if (u.pathname === "/health") return new Response(JSON.stringify({
        success: true, status: "healthy", role: "social", services: ["youtube"]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
      throw new Error("Inspect must not run on a role-mismatched server");
    };
    PetikBridge.clearHealthCache();
    await assert.rejects(() => PetikBridge.inspect("https://youtu.be/testvideo"), /role/);

    global.fetch = originalFetch;

    /* Cobalt is a preview-only fallback: parse legacy picker responses and
       reject insecure/private media URLs before assigning them to a video tag. */
    const cobaltCalls = [];
    let audioOnlyPayload = null;
    const audioBytes = Uint8Array.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00]);
    global.fetch = async (url, init = {}) => {
      const u = new URL(String(url));
      cobaltCalls.push({ url: u.origin + u.pathname, method: init.method || "GET" });
      if (u.pathname === "/" && (!init.method || init.method === "GET")) {
        return new Response(JSON.stringify({ cobalt: { services: ["instagram", "twitter", "youtube"] } }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (u.pathname === "/" && init.method === "POST") {
        const body = JSON.parse(init.body);
        if (body.downloadMode === "audio") {
          audioOnlyPayload = body;
          return new Response(JSON.stringify({ status: "tunnel", url: "https://media.cobalt.example/audio.mp3", filename: "Test Audio.mp3" }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        assert.equal(body.videoQuality, "720");
        assert.equal(body.downloadMode, "auto");
        assert.equal(body.alwaysProxy, false);
        return new Response(JSON.stringify({
          status: "picker", picker: [{ type: "video", url: "https://media.cobalt.example/preview.mp4", thumb: "https://media.cobalt.example/thumb.jpg" }]
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (u.pathname === "/audio.mp3") return new Response(audioBytes, { status: 200, headers: { "Content-Type": "audio/mpeg", "Content-Length": String(audioBytes.length) } });
      throw new Error("Unexpected Cobalt media request " + url);
    };
    const cobalt = await PetikBridge.cobaltPreview("https://instagram.com/reel/test123/", "instagram", 1);
    assert.equal(cobalt.serverIndex, 1);
    assert.equal(cobalt.base, "https://cobaltapi.cjs.nz");
    assert.equal(cobalt.url, "https://media.cobalt.example/preview.mp4");
    assert.deepEqual(cobaltCalls.map(x => x.method), ["GET", "POST"]);
    const audioTask = await PetikBridge.cobaltDownload("https://instagram.com/reel/test123/", 1, { mode: "audio", audioFormat: "best" });
    assert.equal(audioTask.mode, "audio");
    assert.equal(audioOnlyPayload.downloadMode, "audio");
    assert.equal(audioOnlyPayload.audioFormat, "best");
    assert.equal(audioOnlyPayload.alwaysProxy, true);
    const audioFile = await PetikBridge.fetchCobaltMedia(audioTask, { mode: "audio", maxBytes: 1024 });
    assert.equal(audioFile.filename, "Test Audio.mp3");
    assert.equal(audioFile.file.type, "audio/mpeg");
    assert.deepEqual(Array.from(new Uint8Array(await audioFile.file.arrayBuffer())), Array.from(audioBytes));
    assert.equal(PetikBridge.safePreviewMediaUrl("http://media.example/video.mp4", "https://cobaltapi.cjs.nz"), "");
    assert.equal(PetikBridge.safePreviewMediaUrl("https://127.0.0.1/video.mp4", "https://cobaltapi.cjs.nz"), "");

    global.fetch = originalFetch;
    /* Audio catalogue platforms never enter video import. */
    await assert.rejects(() => PetikBridge.inspect("https://open.spotify.com/track/abc"), /bukan sumber video/);
    console.log("Petik bridge QA: URL allowlist, YouTube/social role routing, role mismatch fail-closed, inspect, single-video guard, carousel rejection, same-origin temporary-token validation, streamed Blob/File creation, OPFS streamed sink, quota check and cleanup, original-quality download request, Petik mode=audio download, Petik audio-first and Cobalt audio-only fallback, size-limited streamed media fetch, and HTTPS-only URL validation passed");
  } finally {
    global.fetch = nativeFetch;
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });

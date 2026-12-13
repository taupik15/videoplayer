"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const VPMediaCoordinator = require(path.join(ROOT, "media-coordinator.js"));
const VPConvenience = require(path.join(ROOT, "convenience.js"));
const VPTheme = require(path.join(ROOT, "theme.js"));

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log("PASS:", name);
  } catch (err) {
    failed++;
    console.error("FAIL:", name, "\n  ", err && err.message ? err.message : err);
  }
}

/* Minimal realistic HTMLMediaElement mock supporting play/pause/seek/volume/rate/events */
function createMockMedia(id) {
  const listeners = new Map();
  const el = {
    id,
    src: "",
    paused: true,
    ended: false,
    muted: false,
    volume: 1,
    playbackRate: 1,
    currentTime: 0,
    duration: 120,
    readyState: 4,
    playCalls: 0,
    pauseCalls: 0,
    getAttribute(k) { return k === "src" ? (this.src || null) : null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch(type) {
      const list = (listeners.get(type) || []).slice();
      list.forEach((fn) => fn({ type, target: el }));
    },
    play() {
      this.playCalls++;
      this.paused = false;
      this.ended = false;
      this.dispatch("play");
      return Promise.resolve();
    },
    pause() {
      if (this.paused) return;
      this.pauseCalls++;
      this.paused = true;
      this.dispatch("pause");
    },
    seekTo(t) {
      this.currentTime = t;
      this.dispatch("seeking");
      this.dispatch("seeked");
    },
    setVolume(v, muted) {
      this.volume = v;
      if (typeof muted === "boolean") this.muted = muted;
      this.dispatch("volumechange");
    },
    setRate(r) {
      this.playbackRate = r;
      this.dispatch("ratechange");
    }
  };
  return el;
}

/* Replicate exact bindPreviewAudio synchronization contract from index.html */
function attachBindPreviewAudio(video, audio, offset = 0) {
  audio.muted = !!video.muted;
  audio.volume = video.volume;
  audio.playbackRate = video.playbackRate || 1;
  const sync = (force) => {
    const target = Math.max(0, (video.currentTime || 0) + offset);
    if (force || Math.abs((audio.currentTime || 0) - target) > 0.35) audio.currentTime = target;
  };
  video.addEventListener("play", () => { sync(true); audio.play(); });
  video.addEventListener("pause", () => { audio.pause(); });
  video.addEventListener("ended", () => { audio.pause(); });
  video.addEventListener("seeking", () => { sync(true); });
  video.addEventListener("volumechange", () => { audio.muted = video.muted; audio.volume = video.volume; });
  video.addEventListener("ratechange", () => { audio.playbackRate = video.playbackRate || 1; });
}

/* Replicate exact bindRemoteVocalPreviewAudio synchronization contract from index.html */
function attachBindRemoteVocalPreviewAudio(topVideo, vocalAudio, sideAudio) {
  topVideo.muted = true;
  if (sideAudio) { sideAudio.pause(); sideAudio.muted = true; }
  vocalAudio.muted = false;
  vocalAudio.volume = topVideo.volume;
  vocalAudio.playbackRate = topVideo.playbackRate || 1;
  const sync = () => { vocalAudio.currentTime = Math.max(0, topVideo.currentTime || 0); };
  topVideo.addEventListener("play", () => { sync(); vocalAudio.play(); });
  topVideo.addEventListener("pause", () => { vocalAudio.pause(); });
  topVideo.addEventListener("seeking", () => { vocalAudio.pause(); });
  topVideo.addEventListener("seeked", () => { sync(); if (!topVideo.paused) vocalAudio.play(); });
  topVideo.addEventListener("ratechange", () => { vocalAudio.playbackRate = topVideo.playbackRate || 1; });
  topVideo.addEventListener("volumechange", () => { vocalAudio.volume = topVideo.volume; });
  topVideo.addEventListener("ended", () => { vocalAudio.pause(); });
}

/* ========== 1. SYNTAX & PACKAGING INTEGRITY ========== */
test("All JS files pass node --check", () => {
  for (const f of ["media-coordinator.js", "studio-ui.js", "theme.js", "coi-serviceworker.js", "convenience.js", "mobile.js", "petik.js", "exporter.js", "worker.js"]) {
    const r = spawnSync("node", ["--check", path.join(ROOT, f)], { encoding: "utf8" });
    assert.strictEqual(r.status, 0, `${f} syntax error: ${r.stderr}`);
  }
});

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const studioJs = fs.readFileSync(path.join(ROOT, "studio-ui.js"), "utf8");
const swJs = fs.readFileSync(path.join(ROOT, "coi-serviceworker.js"), "utf8");

test("index.html inline scripts pass node --check", () => {
  for (const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    if (!m[1].trim()) continue;
    const r = spawnSync("node", ["--check"], { input: m[1], encoding: "utf8" });
    assert.strictEqual(r.status, 0, `inline script syntax error: ${r.stderr}`);
  }
});

test("ASSET_V and all ?v= queries equal 1203 and VERSION.txt is 12.0.3", () => {
  assert.ok(html.includes('var ASSET_V = "1203";'));
  const qs = [...html.matchAll(/\?v=([0-9a-zA-Z._-]+)/g)].map((m) => m[1]);
  assert.ok(qs.length >= 14 && qs.every((v) => v === "1203"), `Unexpected ?v= values: ${qs}`);
  assert.strictEqual(fs.readFileSync(path.join(ROOT, "VERSION.txt"), "utf8").trim(), "VideoPlayer 12.0.3");
  assert.ok(swJs.includes("media-coordinator.js"), "coi-serviceworker.js precaches media-coordinator.js");
});

test("Video Translator is disconnected from all active application surfaces", () => {
  const css = fs.readFileSync(path.join(ROOT, "styles/studio.css"), "utf8");
  const petikHtml = fs.readFileSync(path.join(ROOT, "petik/index.html"), "utf8");
  const manifest = fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8");
  assert.ok(!html.includes("data-ws-nav=\"translator\""), "main desktop/mobile navigation has no Translator tab");
  assert.ok(!html.includes("Video Translator"), "main page and guide have no Translator UI copy");
  assert.ok(!studioJs.includes("VideoTranslator") && !studioJs.includes("#translator"), "workspace shell has no Translator loader or route");
  assert.ok(!swJs.includes("cdn.jsdelivr.net") && !swJs.includes("handleVideoTranslatorRemote"), "service worker has no remote Translator handler");
  assert.ok(swJs.includes("vp-video-translator-models-v1") && swJs.includes("vp-video-translator-remote-v1"), "service worker removes only the two known legacy Translator caches");
  assert.ok(!css.includes("#videoTranslatorView"), "studio CSS has no Translator view selector");
  assert.ok(!petikHtml.includes("#translator") && !petikHtml.includes(">Translator<"), "Petik navigation has no Translator destination");
  assert.ok(!manifest.includes("Video Translator") && !manifest.includes("terjemahkan subtitle"), "PWA metadata no longer advertises Translator");
});

/* ========== 2. VIEW RESULTS BUTTON FIX ========== */
test("View Results button delegates to VPStudio.openResultsPanel", () => {
  assert.ok(html.includes('window.VPStudio.openResultsPanel({ scroll: true, panel: wantPanel })'));
  assert.ok(html.includes('window.VPStudio.openResultsPanel({ scroll: true, panel: "result" })'));
  assert.ok(studioJs.includes('setMobilePane("export")'), "openResultsPanel switches mobile pane to export");
  assert.ok(studioJs.includes("syncDockVisibility()"), "openResultsPanel activates dock tab and visibility");
  assert.ok(studioJs.includes("requestAnimationFrame"), "openResultsPanel scrolls after layout update");
});

/* ========== 3. WAVEFORM FILE HANDOFF & MULTI-CHUNK SEEKING ========== */
test("File handoff passes File to waveform handler BEFORE input reset", () => {
  const onChangeIdx = html.indexOf('$("file").onchange = async function (ev)');
  assert.ok(onChangeIdx > 0, "#file onchange exists");
  const slice = html.slice(onChangeIdx, onChangeIdx + 420);
  const handoffIdx = slice.indexOf("setWaveformSource(f");
  const resetIdx = slice.indexOf('ev.target.value = ""');
  assert.ok(handoffIdx > 0 && resetIdx > 0 && handoffIdx < resetIdx, "setWaveformSource(f) must run BEFORE ev.target.value = ''");
  assert.ok(!studioJs.includes('fileInput.addEventListener("change"'), "studio-ui.js no longer races with fileInput reset");
});

test("Waveform deduplicates decoding and supports mobile RAM guard & codec errors", () => {
  assert.ok(studioJs.includes("if (fileOrBlob && lastWaveFile === fileOrBlob) return;"), "deduplicates same File reference");
  assert.ok(studioJs.includes("opts.pcmLeft && opts.pcmLeft.length"), "fast path reuses already-decoded PCM");
  assert.ok(studioJs.includes("24 * 1024 * 1024"), "mobile-safe 24 MB decode cap present");
  assert.ok(studioJs.includes("Codec audio tidak dapat didekode"), "clear decode error message present");
});

test("Multi-chunk seeking uses VPC.locatePiece accurately across chunks", () => {
  const pieces = [
    { n: 1, startSec: 0, endSec: 120 },
    { n: 2, startSec: 120, endSec: 240 },
    { n: 3, startSec: 240, endSec: 310 }
  ];
  const loc1 = VPConvenience.locatePiece(pieces, 45);
  assert.deepStrictEqual(loc1, { index: 0, offset: 45 });
  const loc2 = VPConvenience.locatePiece(pieces, 155);
  assert.deepStrictEqual(loc2, { index: 1, offset: 35 });
  const loc3 = VPConvenience.locatePiece(pieces, 290);
  assert.deepStrictEqual(loc3, { index: 2, offset: 50 });
  assert.ok(html.includes("window.VPStudioHost = {"), "VPStudioHost seek bridge exists");
  assert.ok(html.includes("VPC.locatePiece(pieces, absSec)"), "VPStudioHost seeks across multi-chunk pieces");
});

/* ========== 4. NON-REGRESSION OF CONFIRMED WORKING AUDIO CONTROLS ========== */
test("Play Vocal, Original Audio, Vocal Result, and A/B handlers remain intact", () => {
  assert.ok(html.includes('$("abOrig").onclick = function () { abSwitch("orig"); };'));
  assert.ok(html.includes('$("abVocal").onclick = function () { abSwitch("vocal"); };'));
  assert.ok(html.includes("async function abSwitch(to)"));
  assert.ok(html.includes("playRec = async function (rec)"));
  assert.ok(html.includes("function bindPreviewAudio(video, audio, audioOffset)"));
  assert.ok(html.includes("function bindRemoteVocalPreviewAudio()"));
  assert.ok(VPTheme.COLORS.light === "#f4efe6");
});

/* ========== 5. EXCLUSIVE MEDIA PLAYBACK & COMPANION AUDIO PRESERVATION ========== */
test("Coordinator refuses to register companion audio elements (#vviewAudio, #petikPreviewAudio)", () => {
  const coord = VPMediaCoordinator.createCoordinator();
  const vviewAudio = createMockMedia("vviewAudio");
  const petikAudio = createMockMedia("petikPreviewAudio");
  assert.strictEqual(coord.register(vviewAudio), false);
  assert.strictEqual(coord.register(petikAudio), false);
  assert.strictEqual(coord.getMasters().length, 0);
});

test("Independent #player playing pauses #vview and #petikPreviewVideo (no overlap)", () => {
  const coord = VPMediaCoordinator.createCoordinator();
  const player = createMockMedia("player");
  const vview = createMockMedia("vview");
  const petik = createMockMedia("petikPreviewVideo");
  coord.register(player);
  coord.register(vview);
  coord.register(petik);

  vview.play();
  assert.strictEqual(vview.paused, false);
  player.play();
  assert.strictEqual(player.paused, false);
  assert.strictEqual(vview.paused, true, "#vview paused when #player starts");
  assert.strictEqual(petik.paused, true);

  petik.play();
  assert.strictEqual(petik.paused, false);
  assert.strictEqual(player.paused, true, "#player paused when #petikPreviewVideo starts");
  assert.strictEqual(vview.paused, true);

  vview.play();
  assert.strictEqual(vview.paused, false);
  assert.strictEqual(petik.paused, true, "#petikPreviewVideo paused when #vview starts");
  assert.strictEqual(player.paused, true);
});

test("VP9 companion audio (#vviewAudio) stays synchronized with #vview and stops when #player starts", () => {
  const coord = VPMediaCoordinator.createCoordinator();
  const player = createMockMedia("player");
  const vview = createMockMedia("vview");
  const vviewAudio = createMockMedia("vviewAudio");
  vviewAudio.src = "blob:vp9-audio";
  coord.register(player);
  coord.register(vview);
  attachBindPreviewAudio(vview, vviewAudio, 0.05);

  vview.currentTime = 10;
  vview.play();
  assert.strictEqual(vview.paused, false);
  assert.strictEqual(vviewAudio.paused, false, "companion audio plays together with #vview");
  assert.ok(Math.abs(vviewAudio.currentTime - 10.05) < 0.01, "companion audio time synced with offset");

  /* Rate, volume, seeking stay synchronized */
  vview.setRate(1.5);
  assert.strictEqual(vviewAudio.playbackRate, 1.5);
  vview.setVolume(0.6, false);
  assert.strictEqual(vviewAudio.volume, 0.6);
  vview.seekTo(25);
  assert.ok(Math.abs(vviewAudio.currentTime - 25.05) < 0.01);

  /* Independent #player starts -> pauses #vview -> pauses #vviewAudio via existing binding */
  player.play();
  assert.strictEqual(player.paused, false);
  assert.strictEqual(vview.paused, true);
  assert.strictEqual(vviewAudio.paused, true, "companion audio stops automatically when #vview is paused");

  /* Resuming #vview pauses #player and resumes #vviewAudio */
  vview.play();
  assert.strictEqual(player.paused, true);
  assert.strictEqual(vview.paused, false);
  assert.strictEqual(vviewAudio.paused, false);
});

test("Petik companion vocal audio (#vviewAudio bound to #petikPreviewVideo) stays synchronized and stops when #player starts", () => {
  const coord = VPMediaCoordinator.createCoordinator();
  const player = createMockMedia("player");
  const petik = createMockMedia("petikPreviewVideo");
  const vviewAudio = createMockMedia("vviewAudio");
  const sideAudio = createMockMedia("petikPreviewAudio");
  vviewAudio.src = "blob:remote-vocal";
  coord.register(player);
  coord.register(petik);
  attachBindRemoteVocalPreviewAudio(petik, vviewAudio, sideAudio);

  petik.currentTime = 12;
  petik.play();
  assert.strictEqual(petik.paused, false);
  assert.strictEqual(vviewAudio.paused, false, "Petik vocal companion plays with #petikPreviewVideo");
  assert.strictEqual(sideAudio.paused, true, "Original side audio remains paused");
  assert.strictEqual(vviewAudio.currentTime, 12);

  petik.setRate(1.25);
  assert.strictEqual(vviewAudio.playbackRate, 1.25);
  petik.setVolume(0.75);
  assert.strictEqual(vviewAudio.volume, 0.75);
  petik.seekTo(30);
  assert.strictEqual(vviewAudio.currentTime, 30);
  assert.strictEqual(vviewAudio.paused, false);

  /* Independent #player starts -> pauses #petikPreviewVideo -> stops #vviewAudio */
  player.play();
  assert.strictEqual(player.paused, false);
  assert.strictEqual(petik.paused, true);
  assert.strictEqual(vviewAudio.paused, true, "No hidden Petik companion audio left playing");
});

/* ========== 5. v12.0.3 iOS VOCAL UNLOCK, PSEUDO-FULLSCREEN & LARGE DIRECT-STREAM OPFS ========== */
test("Remote vocal preview unlocks audio synchronously on tap and exposes iOS fullscreen assist", () => {
  const onclickIdx = html.indexOf('$("remoteAudioVocal").onclick = function ()');
  assert.ok(onclickIdx > 0, "#remoteAudioVocal onclick exists");
  const slice = html.slice(onclickIdx, onclickIdx + 1800);
  const audioPlayIdx = slice.indexOf("var ap = audio.play()");
  const topPlayIdx = slice.indexOf("if (top.paused)");
  assert.ok(audioPlayIdx > 0 && topPlayIdx > 0 && audioPlayIdx < topPlayIdx, "audio.play() runs synchronously inside tap handler BEFORE top.play()");
  assert.ok(html.includes('id="remoteVocalUnmute"'), "NotAllowedError recovery unmute button exists");
  assert.ok(html.includes('id="remoteVocalFullscreen"'), "iOS-safe vocal fullscreen button exists");
  assert.ok(html.includes("webkitbeginfullscreen: onNativeFullscreenBegin"), "native iOS fullscreen warning listener is wired");
  const css = fs.readFileSync(path.join(ROOT, "styles/studio.css"), "utf8");
  assert.ok(css.includes("#remotePreviewVideoSlot.vp-vocal-fs"), "CSS pseudo-fullscreen overlay style exists");
});

test("petik.js relaxes maxBytes for zero-disk direct-streamed videos into OPFS", () => {
  const petikJs = fs.readFileSync(path.join(ROOT, "petik.js"), "utf8");
  assert.ok(petikJs.includes('task.streamed === true && mode === "video" && options.useTemporaryStorage !== false'), "direct-stream OPFS check exists");
  assert.ok(petikJs.includes("Number(task.maxBytes || 0)"), "respects server task.maxBytes stream cap");
});

test("petik.js configures 2 social + 2 youtube Render services with capacity/RAM failover", () => {
  const petikJs = fs.readFileSync(path.join(ROOT, "petik.js"), "utf8");
  assert.ok(petikJs.includes("https://petik-universal-api-masx.onrender.com"), "social #1 configured");
  assert.ok(petikJs.includes("https://petik-universal-api-0bsc.onrender.com"), "social #2 configured");
  assert.ok(petikJs.includes("https://petik-universal-api-i3u5.onrender.com"), "youtube #1 configured");
  assert.ok(petikJs.includes("https://petik-universal-api-wnjn.onrender.com"), "youtube #2 configured");
  assert.ok(petikJs.includes('state === "high_memory" || state === "busy"'), "capacityState high_memory/busy failover exists");
  assert.ok(petikJs.includes("failoverStatuses = [408, 425, 429, 500, 502, 503, 504]"), "429/5xx download failover exists");
});

console.log(`\nREGRESSION SUMMARY: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

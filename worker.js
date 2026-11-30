/* Worker inferensi. Hanya WASM. proxy ORT dimatikan supaya tidak ada
   worker bersarang. Jumlah thread dibaca dari ort.env.wasm.numThreads
   SETELAH sesi dibuat — ORT menurunkan angka ini kalau halaman tidak
   cross-origin isolated. */
importScripts("dsp.js");
importScripts("https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.js");

var ORT_BASE = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";
var sessions = [];
var kind = null;
var cfg = null;
var modelBytes = 0;
var threadsRequested = 1;

function fail(e) {
  self.postMessage({
    op: "error",
    message: (e && (e.message || String(e))) || "Error tidak dikenal",
    stack: (e && e.stack) || ""
  });
}

function envInfo() {
  return {
    isolated: !!self.crossOriginIsolated,
    sab: typeof SharedArrayBuffer === "function",
    requested: threadsRequested,
    envThreads: ort.env.wasm.numThreads,
    hw: (navigator.hardwareConcurrency || 1)
  };
}

self.onmessage = function (ev) {
  var m = ev.data;
  var job;
  if (m.op === "init") job = onInit(m);
  else if (m.op === "load") job = onLoad(m);
  else if (m.op === "run") job = onRun(m);
  else if (m.op === "release") job = onRelease();
  else return;
  Promise.resolve(job).catch(fail);
};

async function onInit(m) {
  var note = Dsp.selfTest();
  threadsRequested = m.threads | 0;
  if (threadsRequested < 1) threadsRequested = 1;
  if (threadsRequested > 4) threadsRequested = 4;
  ort.env.wasm.wasmPaths = ORT_BASE;
  ort.env.wasm.numThreads = threadsRequested;
  ort.env.wasm.proxy = false;
  ort.env.wasm.simd = true;
  var info = envInfo();
  info.op = "inited";
  info.dsp = note;
  self.postMessage(info);
}

async function dropSessions() {
  var old = sessions;
  sessions = [];
  for (var i = 0; i < old.length; i++) {
    try { await old[i].session.release(); } catch (e) {}
  }
}

async function onRelease() {
  await dropSessions();
  kind = null;
  cfg = null;
  self.postMessage({ op: "released" });
}

async function onLoad(m) {
  await dropSessions();
  kind = m.kind;
  cfg = m.cfg;
  modelBytes = 0;
  var opts = {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "basic",
    enableCpuMemArena: false,
    enableMemPattern: false
  };
  var t0 = performance.now();
  for (var i = 0; i < m.parts.length; i++) {
    var part = m.parts[i];
    modelBytes += part.buf.byteLength;
    var session = await ort.InferenceSession.create(new Uint8Array(part.buf), opts);
    sessions.push({ role: part.role, session: session });
    part.buf = null;
  }
  var info = envInfo();
  info.op = "loaded";
  info.loadMs = performance.now() - t0;
  info.modelBytes = modelBytes;
  info.inputs = sessions.map(function (s) {
    return {
      role: s.role,
      input: s.session.inputNames[0],
      output: s.session.outputNames[0]
    };
  });
  self.postMessage(info);
}

async function onRun(m) {
  if (!sessions.length) throw new Error("Model belum dimuat di Worker");
  var L = new Float32Array(m.l);
  var R = new Float32Array(m.r);
  var useful = m.usefulSec;
  if (!(useful > 0)) throw new Error("Durasi audio uji tidak sah");
  var peak = modelBytes;
  function note(extra) { if (modelBytes + extra > peak) peak = modelBytes + extra; }
  var out;
  if (kind === "spleeter") out = await runSpleeter(L, R, note);
  else if (kind === "mdx") out = await runMdx(L, R, note);
  else throw new Error("Jenis model tidak dikenal");
  var totalMs = out.stftMs + out.vocalMs + out.accMs + out.istftMs;
  var info = envInfo();
  self.postMessage({
    op: "result",
    run: m.run,
    rtf: (totalMs / 1000) / useful,
    totalMs: totalMs,
    stftMs: out.stftMs,
    vocalMs: out.vocalMs,
    accMs: out.accMs,
    istftMs: out.istftMs,
    frames: out.frames,
    splits: out.splits,
    padFrames: out.padFrames,
    chunks: out.chunks,
    outSamples: out.outSamples,
    inSamples: L.length,
    peakBytes: peak,
    envThreads: info.envThreads,
    isolated: info.isolated,
    l: out.l,
    r: out.r
  }, [out.l.buffer, out.r.buffer]);
}

async function runMdx(L, R, note) {
  var pack = Dsp.mdxEnvelope(cfg.N, cfg.H, cfg.T);
  var n = L.length;
  var outL = new Float32Array(n), outR = new Float32Array(n);
  var chunks = Math.ceil(n / cfg.GEN);
  var stftMs = 0, vocalMs = 0, istftMs = 0;
  for (var i = 0; i < chunks; i++) {
    var xL = Dsp.pcmWindow(L, i * cfg.GEN - cfg.TR, cfg.CH);
    var xR = Dsp.pcmWindow(R, i * cfg.GEN - cfg.TR, cfg.CH);
    var inp = new Float32Array(4 * cfg.F * cfg.T);
    note(inp.byteLength + xL.byteLength + xR.byteLength + outL.byteLength * 2);
    var t0 = performance.now();
    Dsp.mdxStft(xL, cfg, pack.win, inp, 0);
    Dsp.mdxStft(xR, cfg, pack.win, inp, 1);
    stftMs += performance.now() - t0;
    self.postMessage({ op: "progress", msg: "Inferensi potongan " + (i + 1) + " dari " + chunks + "…" });
    t0 = performance.now();
    var session = sessions[0].session;
    var tensor = new ort.Tensor("float32", inp, [1, 4, cfg.F, cfg.T]);
    var res = await session.run({ [session.inputNames[0]]: tensor });
    vocalMs += performance.now() - t0;
    var ot = res[session.outputNames[0]];
    var spec = ot.data;
    t0 = performance.now();
    var segL = Dsp.mdxIstft(spec, 0, cfg, pack.win, pack.env);
    var segR = Dsp.mdxIstft(spec, 1, cfg, pack.win, pack.env);
    istftMs += performance.now() - t0;
    try { ot.dispose(); } catch (e) {}
    var dst = i * cfg.GEN;
    var c = Math.min(cfg.GEN, n - dst);
    outL.set(segL.subarray(0, c), dst);
    outR.set(segR.subarray(0, c), dst);
  }
  return {
    l: outL, r: outR, stftMs: stftMs, vocalMs: vocalMs, accMs: 0, istftMs: istftMs,
    frames: cfg.T, splits: 0, padFrames: 0, chunks: chunks, outSamples: n
  };
}

async function runSpleeter(L, R, note) {
  var N = 4096, hop = 1024;
  var win = Dsp.hannPeriodic(N);
  self.postMessage({ op: "progress", msg: "STFT…" });
  var t0 = performance.now();
  var left = Dsp.stftCenterFalse(L, N, hop, win);
  var right = Dsp.stftCenterFalse(R, N, hop, win);
  var stftMs = performance.now() - t0;
  var frames = left.frames;
  if (frames !== right.frames) throw new Error("Jumlah bingkai kiri dan kanan berbeda");
  if (frames < 1) throw new Error("Audio terlalu pendek untuk FFT Spleeter (butuh minimal 4096 sampel)");
  var padFrames = frames % 512 === 0 ? 0 : 512 - (frames % 512);
  var total = frames + padFrames;
  var splits = total / 512;
  var mag = new Float32Array(2 * splits * 512 * 1024);
  for (var c = 0; c < 2; c++) {
    var spec = c === 0 ? left : right;
    for (var t = 0; t < frames; t++) {
      var s = (t / 512) | 0, ti = t % 512;
      var dst = ((c * splits + s) * 512 + ti) * 1024;
      var src = t * spec.bins;
      for (var f = 0; f < 1024; f++) {
        var re = spec.real[src + f], im = spec.imag[src + f];
        mag[dst + f] = Math.hypot(re, im);
      }
    }
  }
  note(mag.byteLength + left.real.byteLength * 4);
  var vSess = null, aSess = null;
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].role === "vocals") vSess = sessions[i].session;
    if (sessions[i].role === "acc") aSess = sessions[i].session;
  }
  if (!vSess || !aSess) throw new Error("Model Spleeter tidak lengkap (vokal dan iringan)");
  var shape = [2, splits, 512, 1024];
  self.postMessage({ op: "progress", msg: "Inferensi vokal (" + splits + " split)…" });
  t0 = performance.now();
  var vRes = await vSess.run({ [vSess.inputNames[0]]: new ort.Tensor("float32", mag.slice(), shape) });
  var vocalMs = performance.now() - t0;
  var vTensor = vRes[vSess.outputNames[0]];
  var vData = new Float32Array(vTensor.data);
  try { vTensor.dispose(); } catch (e) {}
  self.postMessage({ op: "progress", msg: "Inferensi iringan…" });
  t0 = performance.now();
  var aRes = await aSess.run({ [aSess.inputNames[0]]: new ort.Tensor("float32", mag.slice(), shape) });
  var accMs = performance.now() - t0;
  var aTensor = aRes[aSess.outputNames[0]];
  var aData = new Float32Array(aTensor.data);
  try { aTensor.dispose(); } catch (e) {}
  if (vData.length !== aData.length) throw new Error("Bentuk keluaran vokal dan iringan tidak sama");
  t0 = performance.now();
  for (var ch = 0; ch < 2; ch++) {
    var sp = ch === 0 ? left : right;
    for (var t2 = 0; t2 < frames; t2++) {
      var s2 = (t2 / 512) | 0, ti2 = t2 % 512;
      var base = ((ch * splits + s2) * 512 + ti2) * 1024;
      var sb = t2 * sp.bins;
      for (var f2 = 0; f2 < 1024; f2++) {
        var vv = vData[base + f2], aa = aData[base + f2];
        var v2 = vv * vv, a2 = aa * aa;
        var msk = (v2 + 5e-11) / (v2 + a2 + 1e-10);
        sp.real[sb + f2] *= msk;
        sp.imag[sb + f2] *= msk;
      }
      for (var f3 = 1024; f3 < sp.bins; f3++) { sp.real[sb + f3] = 0; sp.imag[sb + f3] = 0; }
    }
  }
  var yL = Dsp.istftCenterFalse(left.real, left.imag, frames, N, hop, win);
  var yR = Dsp.istftCenterFalse(right.real, right.imag, frames, N, hop, win);
  var istftMs = performance.now() - t0;
  var n = L.length;
  var outL = new Float32Array(n), outR = new Float32Array(n);
  var copyN = Math.min(n, yL.length, yR.length);
  outL.set(yL.subarray(0, copyN));
  outR.set(yR.subarray(0, copyN));
  return {
    l: outL, r: outR, stftMs: stftMs, vocalMs: vocalMs, accMs: accMs, istftMs: istftMs,
    frames: frames, splits: splits, padFrames: padFrames, chunks: 0, outSamples: copyN
  };
}

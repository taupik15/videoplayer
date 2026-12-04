/* Worker inferensi v2. WASM (bawaan) atau WebGPU (opsional, dari saklar di UI). Satu model tetap dimuat.
   Bundel ONNX Runtime dimuat saat init: ort.webgpu.min.js bila WebGPU diminta dan tersedia, selain itu ort.wasm.min.js.
   Worker dibuat ulang setiap saklar WebGPU berubah, jadi satu Worker hanya memuat satu bundel.
   Setiap pesan runRange memproses satu jendela pendek dan mengembalikan
   hanya sampel [outStart, outStart+outLen) pada garis waktu berkas.
   MDX memakai indeks chunk global (kelipatan GEN) supaya sambungan
   batas bagian global menjaga hasil konsisten melintasi pecahan yang dipilih.
   Spleeter memakai STFT yang awalnya kelipatan hop dari sampel 0.
   proxy ORT mati. Thread dibaca dari ort.env.wasm.numThreads setelah sesi. */
importScripts("dsp.js?v=1036");
/* Runtime ONNX: berkas lokal di ort/ dipakai lebih dulu (bisa offline), CDN hanya cadangan. */
var ORT_LOCAL = new URL("ort/", self.location.href).href;
var ORT_CDN = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";
var ORT_BASE = ORT_LOCAL;
var ortSource = "belum dimuat";
function importOrt(file) {
  var bases = [[ORT_LOCAL, "lokal"], [ORT_CDN, "CDN"]], last = null;
  for (var i = 0; i < bases.length; i++) {
    try {
      importScripts(bases[i][0] + file);
      ORT_BASE = bases[i][0];
      ortSource = bases[i][1];
      return;
    } catch (e) { last = e; }
  }
  throw last;
}
var useGpu = false;
var gpuState = { requested: false, note: "" };
var currentBackend = "wasm";
var sessions = [];
var kind = null;
var cfg = null;
var modelBytes = 0;
var threadsRequested = 1;
var cancelFlag = false;
var currentStage = "inisialisasi worker";
/* Cache satu chunk MDX (10.19.3): chunk di batas dua jendela runRange dipakai ulang, bukan dihitung dua kali.
   Hanya aktif bila pesan membawa runId (satu nilai per proses), dan dikosongkan bila sesi berubah. */
var chunkCache = null;

function fail(e) {
  self.postMessage({
    op: "error",
    message: (e && (e.message || String(e))) || "Error tidak dikenal",
    stack: (e && e.stack) || "",
    cancel: !!(e && e.cancel),
    stage: currentStage
  });
}

function checkCancel() {
  if (!cancelFlag) return;
  var e = new Error("Dihentikan.");
  e.cancel = true;
  throw e;
}

function envInfo() {
  return {
    isolated: !!self.crossOriginIsolated,
    sab: typeof SharedArrayBuffer === "function",
    requested: threadsRequested,
    envThreads: ort.env.wasm.numThreads,
    hw: (navigator.hardwareConcurrency || 1),
    webgpuRequested: gpuState.requested,
    webgpuNote: gpuState.note,
    ortSource: ortSource
  };
}

self.onmessage = function (ev) {
  var m = ev.data;
  if (!m) return;
  if (m.op === "cancel") { cancelFlag = true; return; }
  var job;
  if (m.op === "init") job = onInit(m);
  else if (m.op === "load") job = onLoad(m);
  else if (m.op === "runRange") job = onRunRange(m);
  else if (m.op === "inferSp") job = onInferSp(m);
  else if (m.op === "inferMdx") job = onInferMdx(m);
  else if (m.op === "warmSp") job = onWarmSp();
  else if (m.op === "release") job = onRelease();
  else return;
  Promise.resolve(job).catch(fail);
};

async function probeGpu() {
  if (typeof navigator === "undefined" || !navigator.gpu) return { ok: false, note: "WebGPU tidak tersedia di Worker browser ini." };
  try {
    var adapter = await Promise.race([
      navigator.gpu.requestAdapter(),
      new Promise(function (res) { setTimeout(function () { res("timeout"); }, 4000); })
    ]);
    if (adapter === "timeout") return { ok: false, note: "Pengecekan GPU melewati batas waktu." };
    if (!adapter) return { ok: false, note: "Tidak ada GPU yang bisa dipakai browser." };
    return { ok: true, note: "" };
  } catch (e) {
    return { ok: false, note: "Pengecekan GPU gagal: " + ((e && e.message) || e) + "." };
  }
}

async function onInit(m) {
  currentStage = "inisialisasi WASM/ONNX Runtime";
  cancelFlag = false;
  var note = Dsp.selfTest();
  threadsRequested = m.threads | 0;
  if (threadsRequested < 1) threadsRequested = 1;
  if (threadsRequested > 4) threadsRequested = 4;
  gpuState = { requested: !!m.webgpu, note: "" };
  useGpu = false;
  if (gpuState.requested) {
    currentStage = "memeriksa WebGPU";
    var probe = await probeGpu();
    useGpu = probe.ok;
    gpuState.note = probe.note;
  }
  currentStage = "memuat ONNX Runtime";
  if (useGpu) {
    try { importOrt("ort.webgpu.min.js"); }
    catch (e) {
      useGpu = false;
      gpuState.note = "Bundel WebGPU gagal dimuat (" + ((e && e.message) || e) + ").";
    }
  }
  if (!useGpu) importOrt("ort.wasm.min.js");
  currentStage = "inisialisasi WASM/ONNX Runtime";
  ort.env.wasm.wasmPaths = ORT_BASE;
  var sharedMemoryAvailable = !!(self.crossOriginIsolated && typeof SharedArrayBuffer === "function");
  /* Keep the requested choice visible in the UI; only the runtime falls back when
     the browser cannot use shared WASM memory. Model weights/precision are unchanged. */
  var activeThreads = sharedMemoryAvailable ? threadsRequested : 1;
  ort.env.wasm.numThreads = activeThreads;
  ort.env.wasm.proxy = false;
  ort.env.wasm.simd = true;
  var info = envInfo();
  info.op = "inited";
  info.dsp = note;
  info.sharedMemoryAvailable = sharedMemoryAvailable;
  info.activeThreads = ort.env.wasm.numThreads;
  self.postMessage(info);
}

async function dropSessions() {
  var old = sessions;
  sessions = [];
  chunkCache = null;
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
  chunkCache = null;
  currentStage = "persiapan sesi model ONNX";
  await dropSessions();
  kind = m.kind;
  cfg = m.cfg || null;
  modelBytes = 0;
  function sessionOpts(gpu) {
    return {
      executionProviders: gpu ? ["webgpu", "wasm"] : ["wasm"],
      graphOptimizationLevel: "basic",
      enableCpuMemArena: false,
      enableMemPattern: false
    };
  }
  var gpuStillOk = useGpu;
  var backends = [];
  var fallbackNote = "";
  var t0 = performance.now();
  try {
    for (var i = 0; i < m.parts.length; i++) {
      checkCancel();
      var part = m.parts[i];
      currentStage = "membuat sesi " + (gpuStillOk ? "WebGPU" : "WASM") + " untuk " + (part.label || part.role || (i + 1));
      modelBytes += part.buf.byteLength;
      var session = null;
      if (gpuStillOk) {
        try {
          session = await ort.InferenceSession.create(new Uint8Array(part.buf), sessionOpts(true));
          backends.push("webgpu");
        } catch (gpuErr) {
          /* Sesi GPU gagal: bagian ini dan sisanya dibuat ulang dengan WASM dari buffer yang sama. */
          gpuStillOk = false;
          fallbackNote = "Sesi WebGPU gagal (" + ((gpuErr && gpuErr.message) || gpuErr) + "); memakai WASM.";
          checkCancel();
          currentStage = "membuat sesi WASM (cadangan) untuk " + (part.label || part.role || (i + 1));
        }
      }
      if (!session) {
        session = await ort.InferenceSession.create(new Uint8Array(part.buf), sessionOpts(false));
        backends.push("wasm");
      }
      sessions.push({ role: part.role, session: session });
      part.buf = null;
    }
    checkCancel();
  } catch (loadErr) {
    /* Lepaskan sesi parsial dan buffer model yang sudah ditransfer bila pembuatan sesi gagal. */
    await dropSessions();
    if (m && Array.isArray(m.parts)) {
      for (var j = 0; j < m.parts.length; j++) if (m.parts[j]) m.parts[j].buf = null;
    }
    kind = null; cfg = null; modelBytes = 0;
    if (loadErr && /out of memory|memory access out of bounds|allocation failed/i.test(String(loadErr.message || loadErr))) {
      loadErr.message = "WASM kehabisan memori saat " + currentStage + ". Tutup tab/aplikasi lain, lalu muat ulang halaman dan coba lagi. Model dan presisi tidak diturunkan. Detail: " + loadErr.message;
    }
    throw loadErr;
  }
  var gpuCount = backends.filter(function (b) { return b === "webgpu"; }).length;
  currentBackend = gpuCount === 0 ? "wasm" : (gpuCount === backends.length ? "webgpu" : "mixed");
  if (fallbackNote) gpuState.note = (gpuState.note ? gpuState.note + " " : "") + fallbackNote;
  var info = envInfo();
  info.op = "loaded";
  info.backend = currentBackend;
  info.backends = backends;
  info.gpuNote = gpuState.note;
  info.loadMs = performance.now() - t0;
  info.modelBytes = modelBytes;
  info.inputs = sessions.map(function (s) {
    return { role: s.role, input: s.session.inputNames[0], output: s.session.outputNames[0] };
  });
  self.postMessage(info);
}

async function onRunRange(m) {
  currentStage = "inferensi Vocal Remover";
  if (!sessions.length) throw new Error("Model belum dimuat di Worker");
  cancelFlag = false;
  /* Buffers are transferred from the main thread; reuse them instead of copying. */
  var L = m.l instanceof Float32Array ? m.l : new Float32Array(m.l);
  var R = m.r instanceof Float32Array ? m.r : new Float32Array(m.r);
  var outLen = m.outLen | 0;
  if (!(outLen > 0)) throw new Error("Panjang keluaran tidak sah");
  var peak = modelBytes;
  function note(extra) { if (modelBytes + extra > peak) peak = modelBytes + extra; }
  var out;
  if (kind === "spleeter") out = await runSpleeterRange(L, R, m.bufStart, m.outStart, outLen, note, m);
  else if (kind === "mdx") out = await runMdxRange(L, R, m.bufStart, m.outStart, outLen, note, m);
  else throw new Error("Jenis model tidak dikenal");
  var totalMs = out.stftMs + out.vocalMs + out.guideMs + out.istftMs;
  self.postMessage({
    op: "result",
    totalMs: totalMs,
    stftMs: out.stftMs,
    vocalMs: out.vocalMs,
    guideMs: out.guideMs,
    istftMs: out.istftMs,
    chunks: out.chunks || 0,
    reused: out.reused || 0,
    splits: out.splits || 0,
    frames: out.frames || 0,
    outSamples: out.outSamples,
    peakBytes: peak,
    envThreads: ort.env.wasm.numThreads,
    backend: currentBackend,
    l: out.l,
    r: out.r,
  }, [out.l.buffer, out.r.buffer]);
}

/* Pipeline DSP-GPU (10.20.1): hanya inferensi Spleeter (vokal lalu pembanding, urutan dan masukan sama seperti runSpleeterInner).
   STFT dan masker+ISTFT dikerjakan di dsp-worker.js. Keluaran model disalin (slice) sebelum dipindah ke halaman:
   buffer ORT tidak boleh ditransfer karena pada backend WASM ia bisa berupa memori heap WASM. */
async function onInferSp(m) {
  currentStage = "inferensi Spleeter (pipeline)";
  if (!sessions.length || kind !== "spleeter") throw new Error("Model Spleeter belum dimuat di Worker");
  cancelFlag = false;
  var mag = m.mag instanceof Float32Array ? m.mag : new Float32Array(m.mag);
  var splits = m.splits | 0;
  if (!(splits > 0) || mag.length !== 2 * splits * 512 * 1024) throw new Error("Bentuk masukan Spleeter tidak sah");
  var vSess = null, guideSess = null;
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].role === "vocals") vSess = sessions[i].session;
    if (sessions[i].role === "guide") guideSess = sessions[i].session;
  }
  if (!vSess || !guideSess) throw new Error("Model Spleeter tidak lengkap (vokal dan model pembanding internal)");
  var shape = [2, splits, 512, 1024];
  var vInput = null, vRes = null, vT = null, gInput = null, gRes = null, gT = null;
  var vOut = null, gOut = null, vocalMs = 0, guideMs = 0, t0;
  try {
    checkCancel();
    self.postMessage({ op: "progress", msg: "Bagian " + ((m.piece | 0) + 1) + " · inferensi vokal (" + splits + " split)" });
    t0 = performance.now();
    vInput = new ort.Tensor("float32", mag, shape);
    vRes = await vSess.run({ [vSess.inputNames[0]]: vInput });
    vocalMs = performance.now() - t0;
    vT = vRes[vSess.outputNames[0]];
    vOut = vT.data.slice();
    try { vT.dispose(); } catch (e1) {}
    vT = null; vRes = null;
    checkCancel();
    self.postMessage({ op: "progress", msg: "Bagian " + ((m.piece | 0) + 1) + " · pembanding mask vokal" });
    t0 = performance.now();
    gInput = new ort.Tensor("float32", mag, shape);
    gRes = await guideSess.run({ [guideSess.inputNames[0]]: gInput });
    guideMs = performance.now() - t0;
    gT = gRes[guideSess.outputNames[0]];
    gOut = gT.data.slice();
    try { gT.dispose(); } catch (e2) {}
    gT = null; gRes = null;
  } finally {
    try { if (vT) vT.dispose(); } catch (e3) {}
    try { if (gT) gT.dispose(); } catch (e4) {}
  }
  if (vOut.length !== gOut.length) throw new Error("Bentuk keluaran model vokal dan pembanding tidak sama");
  self.postMessage({
    op: "inferred", vocalMs: vocalMs, guideMs: guideMs, splits: splits,
    peakBytes: modelBytes + mag.byteLength + vOut.byteLength + gOut.byteLength,
    backend: currentBackend, v: vOut, g: gOut
  }, [vOut.buffer, gOut.buffer]);
}

/* Pipeline DSP-GPU UVR/MDX-Net (10.21.2): mendukung batch 1 (bawaan) dan batch 2 (eksperimental) [B, 4, F, T].
   Jika batch > 1 ditolak model/WebGPU (mis. dimensi batch statis=1), otomatis fallback ke batch=1 per chunk tanpa gagal. */
async function onInferMdx(m) {
  currentStage = "inferensi UVR (pipeline)";
  if (!sessions.length || kind !== "mdx" || !cfg) throw new Error("Model UVR belum dimuat di Worker");
  cancelFlag = false;
  var batch = (m.batch | 0) > 1 ? (m.batch | 0) : 1;
  var stride = 4 * cfg.F * cfg.T;
  var inp = m.inp instanceof Float32Array ? m.inp : new Float32Array(m.inp);
  if (inp.length !== batch * stride) throw new Error("Bentuk masukan UVR tidak sah");
  var session = sessions[0].session;
  var inName = session.inputNames[0], outName = session.outputNames[0];
  var out = null, vocalMs = 0, fallbackBatch1 = false, fallbackNote = "";

  async function runSingle(buf) {
    var tensor = null, res = null, ot = null;
    try {
      checkCancel();
      var t0 = performance.now();
      tensor = new ort.Tensor("float32", buf, [1, 4, cfg.F, cfg.T]);
      res = await session.run({ [inName]: tensor });
      vocalMs += performance.now() - t0;
      ot = res[outName];
      return ot.data.slice();
    } finally {
      try { if (ot) ot.dispose(); } catch (e1) {}
      try { if (tensor) tensor.dispose(); } catch (e2) {}
    }
  }

  checkCancel();
  self.postMessage({
    op: "progress",
    msg: "Bagian " + ((m.piece | 0) + 1) + " · grup " + ((m.chunk | 0) + 1) + "/" + (m.chunks | 0)
      + " (pipeline UVR" + (batch > 1 && !m.forceBatch1 ? ", batch " + batch : "") + ")"
  });

  if (batch > 1 && !m.forceBatch1) {
    var tensorB = null, resB = null, otB = null;
    try {
      var tB = performance.now();
      tensorB = new ort.Tensor("float32", inp, [batch, 4, cfg.F, cfg.T]);
      resB = await session.run({ [inName]: tensorB });
      vocalMs = performance.now() - tB;
      otB = resB[outName];
      out = otB.data.slice();
      if (out.length !== batch * stride) throw new Error("Ukuran keluaran batch UVR tidak cocok");
    } catch (be) {
      if (be && be.cancel) throw be;
      /* Model atau WebGPU menolak batch > 1: fallback aman ke batch = 1 untuk setiap chunk di grup ini. */
      fallbackBatch1 = true;
      fallbackNote = (be && be.message) ? String(be.message) : String(be);
      vocalMs = 0;
      out = new Float32Array(batch * stride);
      for (var k = 0; k < batch; k++) {
        var subIn = inp.slice(k * stride, (k + 1) * stride);
        var subOut = await runSingle(subIn);
        out.set(subOut, k * stride);
      }
    } finally {
      try { if (otB) otB.dispose(); } catch (e3) {}
      try { if (tensorB) tensorB.dispose(); } catch (e4) {}
    }
  } else if (batch > 1) {
    out = new Float32Array(batch * stride);
    for (var k2 = 0; k2 < batch; k2++) {
      var subIn2 = inp.slice(k2 * stride, (k2 + 1) * stride);
      var subOut2 = await runSingle(subIn2);
      out.set(subOut2, k2 * stride);
    }
  } else {
    out = await runSingle(inp);
  }

  self.postMessage({
    op: "inferredMdx", vocalMs: vocalMs, batch: batch,
    fallbackBatch1: fallbackBatch1, fallbackNote: fallbackNote,
    peakBytes: modelBytes + inp.byteLength + out.byteLength,
    backend: currentBackend, spec: out
  }, [out.buffer]);
}

/* Pemanasan WebGPU (10.20.1): satu inferensi masukan nol pada bentuk jendela penuh ([2, 2, 512, 1024]) untuk model vokal
   dan pembanding, supaya kompilasi shader terjadi saat persiapan, bukan di proses pertama. Hasil dibuang; tidak ada keadaan
   yang berubah. Kegagalan tidak fatal: dilaporkan lewat note dan sesi tetap dipakai. */
async function onWarmSp() {
  var t0 = performance.now(), note = "";
  if (kind !== "spleeter" || currentBackend !== "webgpu" || sessions.length < 2) {
    self.postMessage({ op: "warmed", ms: 0, skipped: true, note: "" });
    return;
  }
  currentStage = "pemanasan sesi WebGPU";
  var shape = [2, 2, 512, 1024];
  for (var i = 0; i < sessions.length; i++) {
    var sess = sessions[i].session, input = null, res = null, outT = null;
    try {
      input = new ort.Tensor("float32", new Float32Array(2 * 2 * 512 * 1024), shape);
      res = await sess.run({ [sess.inputNames[0]]: input });
      outT = res[sess.outputNames[0]];
      if (outT) { var warmData = outT.data; warmData = null; }
    } catch (e) {
      note = "Pemanasan gagal (" + ((e && e.message) || e) + "); sesi tetap dipakai.";
    } finally {
      try { if (outT) outT.dispose(); } catch (e5) {}
      outT = null; res = null; input = null;
    }
  }
  self.postMessage({ op: "warmed", ms: performance.now() - t0, skipped: false, note: note });
}

async function runMdxRange(L, R, bufStart, outStart, outLen, note, m) {
  var pack = Dsp.mdxEnvelope(cfg.N, cfg.H, cfg.T);
  var outL = new Float32Array(outLen), outR = new Float32Array(outLen);
  var i0 = Math.floor(outStart / cfg.GEN);
  var i1 = Math.ceil((outStart + outLen) / cfg.GEN) - 1;
  if (i1 < i0) i1 = i0;
  var chunks = i1 - i0 + 1;
  var stftMs = 0, vocalMs = 0, istftMs = 0, done = 0, reused = 0;
  var session = sessions[0].session;
  var runId = m.runId | 0;
  var cacheBytes = chunkCache ? (chunkCache.l.byteLength + chunkCache.r.byteLength) : 0;
  for (var i = i0; i <= i1; i++) {
    checkCancel();
    var segL, segR;
    if (runId && chunkCache && chunkCache.runId === runId && chunkCache.idx === i) {
      /* Chunk ini sudah dihitung di jendela sebelumnya dari masukan yang sama; hasilnya identik. */
      segL = chunkCache.l; segR = chunkCache.r;
      reused++; done++;
      self.postMessage({
        op: "progress",
        msg: "Bagian " + ((m.piece | 0) + 1) + ", jendela " + ((m.sub | 0) + 1) + "/" + m.subCount + ", chunk " + done + "/" + chunks + " (dipakai ulang)"
      });
    } else {
      var local = i * cfg.GEN - cfg.TR - bufStart;
      var xL = Dsp.pcmWindow(L, local, cfg.CH);
      var xR = Dsp.pcmWindow(R, local, cfg.CH);
      var inp = new Float32Array(4 * cfg.F * cfg.T);
      note(inp.byteLength + xL.byteLength + xR.byteLength + outL.byteLength * 4 + cacheBytes);
      var t0 = performance.now();
      Dsp.mdxStft(xL, cfg, pack.win, inp, 0);
      Dsp.mdxStft(xR, cfg, pack.win, inp, 1);
      stftMs += performance.now() - t0;
      done++;
      self.postMessage({
        op: "progress",
        msg: "Bagian " + ((m.piece | 0) + 1) + ", jendela " + ((m.sub | 0) + 1) + "/" + m.subCount + ", chunk " + done + "/" + chunks
      });
      t0 = performance.now();
      var tensor = new ort.Tensor("float32", inp, [1, 4, cfg.F, cfg.T]);
      var res = null, ot = null;
      try {
        res = await session.run({ [session.inputNames[0]]: tensor });
        vocalMs += performance.now() - t0;
        ot = res[session.outputNames[0]];
        var spec = ot.data;
        t0 = performance.now();
        segL = Dsp.mdxIstft(spec, 0, cfg, pack.win, pack.env);
        segR = Dsp.mdxIstft(spec, 1, cfg, pack.win, pack.env);
        istftMs += performance.now() - t0;
      } finally {
        /* Selalu lepaskan tensor keluaran (juga saat error) agar buffer ORT tidak menumpuk. */
        try { if (ot) ot.dispose(); } catch (e) {}
        try { tensor.dispose(); } catch (e) {}
        res = null; ot = null;
      }
    }
    var segAbs = i * cfg.GEN;
    var abs0 = Math.max(segAbs, outStart);
    var abs1 = Math.min(segAbs + segL.length, outStart + outLen);
    if (abs1 > abs0) {
      var from = abs0 - segAbs;
      var to = abs0 - outStart;
      var n = abs1 - abs0;
      outL.set(segL.subarray(from, from + n), to);
      outR.set(segR.subarray(from, from + n), to);
    }
    /* Simpan chunk terakhir jendela ini; jendela berikutnya sering dimulai dari chunk yang sama. */
    if (runId && i === i1) chunkCache = { runId: runId, idx: i, l: segL, r: segR };
  }
  return {
    l: outL, r: outR, stftMs: stftMs, vocalMs: vocalMs, guideMs: 0, istftMs: istftMs,
    chunks: chunks - reused, reused: reused, splits: 0, outSamples: outLen
  };
}

async function runSpleeterRange(L, R, bufStart, outStart, outLen, note, m) {
  var full = await runSpleeter(L, R, note, m);
  var outL = new Float32Array(outLen), outR = new Float32Array(outLen);
  var src0 = outStart - bufStart;
  var n = Math.min(outLen, full.l.length - src0, full.r.length - src0);
  if (src0 < 0 || n <= 0) throw new Error("Jendela Spleeter tidak menutup bagian ini (awal " + src0 + ").");
  outL.set(full.l.subarray(src0, src0 + n));
  outR.set(full.r.subarray(src0, src0 + n));
  full.l = null;
  full.r = null;
  return {
    l: outL, r: outR, stftMs: full.stftMs, vocalMs: full.vocalMs, guideMs: full.guideMs, istftMs: full.istftMs,
    chunks: 0, splits: full.splits, frames: full.frames, outSamples: n
  };
}

async function runSpleeter(L, R, note, m) {
  var vTensor = null, guideTensor = null;
  try {
    return await runSpleeterInner(L, R, note, m, function (a, b) { if (a !== undefined) vTensor = a; if (b !== undefined) guideTensor = b; });
  } finally {
    try { if (vTensor) vTensor.dispose(); } catch (e) {}
    try { if (guideTensor) guideTensor.dispose(); } catch (e) {}
  }
}

async function runSpleeterInner(L, R, note, m, hold) {
  var N = 4096, hop = 1024;
  var win = Dsp.hannPeriodic(N);
  checkCancel();
  self.postMessage({ op: "progress", msg: "Bagian " + ((m.piece | 0) + 1) + " · STFT" });
  var t0 = performance.now();
  var left = Dsp.stftCenterFalse(L, N, hop, win);
  var right = Dsp.stftCenterFalse(R, N, hop, win);
  var stftMs = performance.now() - t0;
  var frames = left.frames;
  if (frames !== right.frames) throw new Error("Jumlah bingkai kiri dan kanan berbeda");
  if (frames < 1) throw new Error("Audio terlalu pendek untuk FFT Spleeter (minimal sekitar 0,1 detik)");
  var padFrames = frames % 512 === 0 ? 0 : 512 - (frames % 512);
  var splits = (frames + padFrames) / 512;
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
  var vSess = null, guideSess = null;
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].role === "vocals") vSess = sessions[i].session;
    if (sessions[i].role === "guide") guideSess = sessions[i].session;
  }
  if (!vSess || !guideSess) throw new Error("Model Spleeter tidak lengkap (vokal dan model pembanding internal)");
  var shape = [2, splits, 512, 1024];
  checkCancel();
  self.postMessage({ op: "progress", msg: "Bagian " + ((m.piece | 0) + 1) + " · inferensi vokal (" + splits + " split)" });
  t0 = performance.now();
  var vInput = new ort.Tensor("float32", mag, shape);
  var vRes = await vSess.run({ [vSess.inputNames[0]]: vInput });
  vInput = null;
  var vocalMs = performance.now() - t0;
  var vTensor = vRes[vSess.outputNames[0]];
  hold(vTensor, undefined);
  /* Keep the ORT-owned output buffer; copying it doubles peak mobile RAM. */
  var vData = vTensor.data;
  vRes = null;
  checkCancel();
  self.postMessage({ op: "progress", msg: "Bagian " + ((m.piece | 0) + 1) + " · pembanding mask vokal" });
  t0 = performance.now();
  var guideInput = new ort.Tensor("float32", mag, shape);
  var guideRes = await guideSess.run({ [guideSess.inputNames[0]]: guideInput });
  guideInput = null;
  var guideMs = performance.now() - t0;
  var guideTensor = guideRes[guideSess.outputNames[0]];
  hold(undefined, guideTensor);
  var guideData = guideTensor.data;
  guideRes = null;
  if (vData.length !== guideData.length) throw new Error("Bentuk keluaran model vokal dan pembanding tidak sama");
  t0 = performance.now();
  for (var ch = 0; ch < 2; ch++) {
    var sp = ch === 0 ? left : right;
    for (var t2 = 0; t2 < frames; t2++) {
      var s2 = (t2 / 512) | 0, ti2 = t2 % 512;
      var base = ((ch * splits + s2) * 512 + ti2) * 1024;
      var sb = t2 * sp.bins;
      for (var f2 = 0; f2 < 1024; f2++) {
        var vv = vData[base + f2], aa = guideData[base + f2];
        var v2 = vv * vv, a2 = aa * aa;
        var msk = (v2 + 5e-11) / (v2 + a2 + 1e-10);
        sp.real[sb + f2] *= msk;
        sp.imag[sb + f2] *= msk;
      }
      for (var f3 = 1024; f3 < sp.bins; f3++) { sp.real[sb + f3] = 0; sp.imag[sb + f3] = 0; }
    }
  }
  try { vTensor.dispose(); } catch (e3) {}
  try { guideTensor.dispose(); } catch (e4) {}
  vData = null;
  guideData = null;
  vTensor = null;
  guideTensor = null;
  mag = null;
  var yL = Dsp.istftCenterFalse(left.real, left.imag, frames, N, hop, win);
  var yR = Dsp.istftCenterFalse(right.real, right.imag, frames, N, hop, win);
  var istftMs = performance.now() - t0;
  var n = L.length;
  var outL = new Float32Array(n), outR = new Float32Array(n);
  var copyN = Math.min(n, yL.length, yR.length);
  outL.set(yL.subarray(0, copyN));
  outR.set(yR.subarray(0, copyN));
  return { l: outL, r: outR, stftMs: stftMs, vocalMs: vocalMs, guideMs: guideMs, istftMs: istftMs, splits: splits, frames: frames, outSamples: copyN };
}

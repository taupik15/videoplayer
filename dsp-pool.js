/* dsp-pool.js (Persistent DSP Worker Pool, 10.20.3)
   Mengelola sepasang Worker DSP persisten untuk pipeline Spleeter + WebGPU:
     - Worker A: khusus STFT (op "ping", "stft")
     - Worker B: khusus masker + ISTFT (op "ping", "istft")
   Tanpa ketergantungan DOM agar dapat diuji di Node tanpa browser.

   Status siklus hidup pool:
     "idle" | "creating" | "ready" | "busy" | "failed" | "terminated"

   Jaminan keamanan:
     - Single-flight: permintaan warm()/ensureReady() bersamaan berbagi satu Promise (tidak membuat Worker ganda).
     - Handshake ping wajib: status "ready" hanya ditetapkan setelah KEDUA Worker menjawab ping.
     - ID RPC monotonik unik di seluruh generasi pool; balasan dari generasi lama atau Worker mati diabaikan.
     - Peran Worker A/B dijaga ketat agar STFT dan ISTFT tidak pernah tertukar.
     - Error pada salah satu Worker menandai pool "failed", menolak seluruh RPC tertunda, dan mematikan kedua Worker.
     - dispose() bersifat idempotent: aman dipanggil berulang kali tanpa error tambahan. */
(function (root) {
  "use strict";

  function defaultNow() {
    return (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
  }
  function defaultEpochNow() {
    try {
      if (typeof performance !== "undefined" && performance.timeOrigin) {
        return performance.timeOrigin + performance.now();
      }
    } catch (e) {}
    return null;
  }
  function nn(x) {
    return typeof x === "number" && isFinite(x) && x >= 0 ? x : null;
  }

  function create(opt) {
    opt = opt || {};
    var getUrl = typeof opt.url === "function"
      ? opt.url
      : function () { return opt.url || "dsp-worker.js"; };
    var makeWorker = typeof opt.createWorker === "function"
      ? opt.createWorker
      : function (url) { return new Worker(url); };
    var now = typeof opt.now === "function" ? opt.now : defaultNow;
    var epochNow = typeof opt.epochNow === "function" ? opt.epochNow : defaultEpochNow;

    var state = "idle";
    var generation = 0;
    var rpcSeq = 0;
    var A = null, B = null;
    var initPromise = null;
    var lastReason = "";

    /* Statistik per sesi model (direset saat prepareModel memulai sesi baru). */
    var stats = {
      createCount: 0,       /* jumlah kali pasangan pool dibuat dalam sesi model */
      workerCreateCount: 0, /* jumlah individu Worker DSP dibuat (2 per pasangan) */
      useCount: 0,          /* jumlah PIECE yang memakai pool */
      reuseCount: 0,        /* jumlah PIECE yang memakai ulang Worker yang sudah siap */
      restartCount: 0,      /* jumlah pembuatan ulang setelah pool sebelumnya dihentikan/gagal dalam sesi sama */
      errorCount: 0,        /* jumlah galat Worker DSP */
      abortedRpcCount: 0,   /* jumlah RPC tertunda yang dibatalkan saat pool dilepas/gagal */
      hasCreatedInSession: false
    };
    var prep = null;

    function clonePrep(p) {
      if (!p) return null;
      return {
        trigger: p.trigger,
        modelPrepStartAt: p.modelPrepStartAt,
        startAt: p.startAt,
        startA: p.startA,
        startB: p.startB,
        startAOffset: p.startAOffset,
        startBOffset: p.startBOffset,
        createMs: p.createMs,
        readyAt: p.readyAt,
        totalMs: p.totalMs,
        pingA: p.pingA ? Object.assign({}, p.pingA) : null,
        pingB: p.pingB ? Object.assign({}, p.pingB) : null,
        overlapMs: p.overlapMs,
        readyBeforeModel: p.readyBeforeModel,
        addedWaitMs: p.addedWaitMs,
        modelPrepDoneAt: p.modelPrepDoneAt,
        ok: p.ok,
        error: p.error
      };
    }

    function makeRpcWorker(role, gen) {
      var allowedOps = role === "A" ? ["stft", "mdxStft"] : ["istft", "mdxIstft"];
      var createAt = now();
      var createEpoch = epochNow();
      var w = makeWorker(getUrl(), role);
      var createMs = now() - createAt;
      var waits = {};
      var dead = false;

      function pendingKeys() { return Object.keys(waits); }
      function failAll(err) {
        var keys = pendingKeys();
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i], h = waits[k];
          delete waits[k];
          if (h) h.reject(err);
        }
        return keys.length;
      }

      w.onmessage = function (ev) {
        if (dead || gen !== generation) return;
        var m = ev && ev.data;
        if (!m || m.id == null) return;
        var h = waits[m.id];
        if (!h) return;
        delete waits[m.id];
        if (m.op === "error") {
          var e = new Error(m.message || ("Worker DSP " + role + " gagal"));
          e.dsp = true;
          e.role = role;
          if (m.stack) e.stack = m.stack;
          h.reject(e);
          onWorkerFailure(gen, "worker-" + role + "-error", e);
        } else {
          h.resolve(m);
        }
      };

      w.onerror = function (ev) {
        if (ev && typeof ev.preventDefault === "function") ev.preventDefault();
        if (dead || gen !== generation) return;
        var e = new Error((ev && ev.message) || ("Worker DSP " + role + " gagal dimuat"));
        e.dsp = true;
        e.role = role;
        onWorkerFailure(gen, "worker-" + role + "-onerror", e);
      };

      return {
        role: role,
        generation: gen,
        createAt: createAt,
        createEpoch: createEpoch,
        createMs: createMs,
        pendingCount: function () { return pendingKeys().length; },
        isDead: function () { return dead; },
        call: function (msg, xfer) {
          return new Promise(function (resolve, reject) {
            if (dead || gen !== generation) {
              var ed = new Error("Worker DSP " + role + " sudah dihentikan.");
              ed.dsp = true;
              ed.cancel = true;
              reject(ed);
              return;
            }
            if (!msg || (msg.op !== "ping" && allowedOps.indexOf(msg.op) < 0)) {
              var eo = new Error("Perintah tidak sesuai peran Worker DSP " + role + ": " + (msg && msg.op));
              eo.dsp = true;
              reject(eo);
              return;
            }
            var id = ++rpcSeq;
            msg.id = id;
            waits[id] = { resolve: resolve, reject: reject, op: msg.op };
            try {
              w.postMessage(msg, xfer || []);
            } catch (pe) {
              delete waits[id];
              var ep = pe instanceof Error ? pe : new Error(String(pe));
              ep.dsp = true;
              reject(ep);
              onWorkerFailure(gen, "worker-" + role + "-post-error", ep);
            }
          });
        },
        kill: function (errOverride) {
          if (dead) return 0;
          dead = true;
          try { w.onmessage = null; } catch (e) {}
          try { w.onerror = null; } catch (e) {}
          try { w.terminate(); } catch (e) {}
          var err = errOverride || new Error("Worker DSP " + role + " dihentikan.");
          if (!errOverride) { err.cancel = true; err.dsp = true; }
          return failAll(err);
        }
      };
    }

    function teardownWorkers(errOverride) {
      var aborted = 0;
      var oldA = A, oldB = B;
      A = null;
      B = null;
      if (oldA) aborted += oldA.kill(errOverride);
      if (oldB) aborted += oldB.kill(errOverride);
      stats.abortedRpcCount += aborted;
      return aborted;
    }

    function onWorkerFailure(gen, reason, err) {
      if (gen !== generation) return;
      generation++;
      initPromise = null;
      state = "failed";
      lastReason = reason || "error";
      stats.errorCount++;
      if (prep && !prep.ok && !prep.error) {
        prep.error = (err && err.message) || reason || "error";
      }
      teardownWorkers(err);
    }

    var pingTimeoutMs = typeof opt.pingTimeoutMs === "number" && opt.pingTimeoutMs > 0 ? opt.pingTimeoutMs : 15000;
    function pingOne(rpc) {
      var sentE = epochNow();
      var timer = null;
      var pingP = rpc.call({ op: "ping" }).then(function (m) {
        if (timer) { clearTimeout(timer); timer = null; }
        var arrE = epochNow();
        return {
          readyMs: nn(now() - rpc.createAt),
          bootMs: nn(m.wBoot != null && rpc.createEpoch != null ? m.wBoot - rpc.createEpoch : null),
          outMs: nn(m.wIn != null && sentE != null ? m.wIn - sentE : null),
          backMs: nn(m.wOut != null && arrE != null ? arrE - m.wOut : null)
        };
      }, function (err) {
        if (timer) { clearTimeout(timer); timer = null; }
        throw err;
      });
      return new Promise(function (resolve, reject) {
        timer = setTimeout(function () {
          timer = null;
          var te = new Error("Worker DSP " + rpc.role + " melewati batas waktu handshake (" + pingTimeoutMs + " ms).");
          te.dsp = true;
          te.role = rpc.role;
          onWorkerFailure(rpc.generation, "worker-" + rpc.role + "-ping-timeout", te);
          reject(te);
        }, pingTimeoutMs);
        pingP.then(resolve, reject);
      });
    }

    function startCreation(meta) {
      meta = meta || {};
      var gen = ++generation;
      if (stats.hasCreatedInSession) stats.restartCount++;
      stats.hasCreatedInSession = true;
      stats.createCount++;
      state = "creating";
      lastReason = "";

      var startAt = now();
      var modelStart = typeof meta.modelPrepStartAt === "number" ? meta.modelPrepStartAt : null;
      var pRec = {
        trigger: meta.trigger || "early",
        modelPrepStartAt: modelStart,
        startAt: startAt,
        startA: null,
        startB: null,
        startAOffset: null,
        startBOffset: null,
        createMs: null,
        readyAt: null,
        totalMs: null,
        pingA: null,
        pingB: null,
        overlapMs: null,
        readyBeforeModel: null,
        addedWaitMs: null,
        modelPrepDoneAt: null,
        ok: false,
        error: null
      };
      prep = pRec;

      var createdA = null, createdB = null;
      try {
        pRec.startA = now();
        pRec.startAOffset = modelStart != null ? Math.max(0, pRec.startA - modelStart) : 0;
        createdA = makeRpcWorker("A", gen);
        stats.workerCreateCount++;

        pRec.startB = now();
        pRec.startBOffset = modelStart != null ? Math.max(0, pRec.startB - modelStart) : Math.max(0, pRec.startB - startAt);
        createdB = makeRpcWorker("B", gen);
        stats.workerCreateCount++;

        pRec.createMs = createdA.createMs + createdB.createMs;
        A = createdA;
        B = createdB;
      } catch (ce) {
        if (createdA) createdA.kill();
        if (createdB) createdB.kill();
        A = null;
        B = null;
        state = "failed";
        lastReason = "create-failed";
        stats.errorCount++;
        pRec.error = (ce && ce.message) || String(ce);
        var failErr = ce instanceof Error ? ce : new Error(String(ce));
        failErr.dsp = true;
        return Promise.reject(failErr);
      }

      var p = Promise.all([pingOne(A), pingOne(B)]).then(function (res) {
        if (gen !== generation || state !== "creating") {
          var ec = new Error("Pool DSP dihentikan sebelum siap.");
          ec.cancel = true;
          ec.dsp = true;
          throw ec;
        }
        pRec.pingA = res[0];
        pRec.pingB = res[1];
        pRec.readyAt = now();
        pRec.totalMs = Math.max(0, pRec.readyAt - startAt);
        pRec.ok = true;
        state = "ready";
        initPromise = null;
        return { ok: true, reused: false, generation: gen, prep: clonePrep(pRec) };
      }, function (err) {
        if (gen === generation) {
          pRec.error = (err && err.message) || String(err);
          onWorkerFailure(gen, "handshake-failed", err);
        } else {
          pRec.error = pRec.error || "dibatalkan saat pembuatan";
        }
        throw err;
      });

      initPromise = p;
      return p;
    }

    function warm(meta) {
      if (state === "ready" && A && B && !A.isDead() && !B.isDead()) {
        return Promise.resolve({ ok: true, reused: true, generation: generation, prep: clonePrep(prep) });
      }
      if (state === "creating" && initPromise) {
        return initPromise;
      }
      if (state === "busy") {
        return Promise.resolve({ ok: true, reused: true, busy: true, generation: generation, prep: clonePrep(prep) });
      }
      return startCreation(meta);
    }

    async function acquire(meta) {
      if (state === "busy") {
        var eb = new Error("Pool DSP sedang dipakai pemrosesan lain.");
        eb.dsp = true;
        throw eb;
      }
      var t0 = now();
      var wasReady = (state === "ready" && A && B && !A.isDead() && !B.isDead());
      if (!wasReady) {
        await warm(meta || { trigger: "lazy" });
      }
      if (state !== "ready" || !A || !B || A.isDead() || B.isDead()) {
        var en = new Error("Pool DSP tidak dalam status siap.");
        en.dsp = true;
        throw en;
      }
      state = "busy";
      stats.useCount++;
      if (wasReady) stats.reuseCount++;
      return {
        A: A,
        B: B,
        generation: generation,
        reused: wasReady,
        alreadyWarm: wasReady,
        acquireMs: Math.max(0, now() - t0),
        prep: clonePrep(prep)
      };
    }

    function release(slot, opt) {
      opt = opt || {};
      if (!slot || slot.generation !== generation) return;
      if (opt.terminate || opt.error || state !== "busy" || pendingCount() > 0) {
        dispose(opt.reason || (opt.error ? "release-error" : (pendingCount() > 0 ? "release-pending" : "release-unsafe")));
        return;
      }
      state = "ready";
    }

    function pendingCount() {
      return (A ? A.pendingCount() : 0) + (B ? B.pendingCount() : 0);
    }

    function dispose(reason) {
      if (state === "terminated" && !A && !B && !initPromise) return 0;
      generation++;
      initPromise = null;
      lastReason = reason || "dispose";
      var aborted = teardownWorkers();
      state = "terminated";
      return aborted;
    }

    function recordModelOverlap(modelPrepStartAt, modelPrepDoneAt) {
      if (!prep || typeof modelPrepStartAt !== "number" || typeof modelPrepDoneAt !== "number") return;
      prep.modelPrepStartAt = modelPrepStartAt;
      prep.modelPrepDoneAt = modelPrepDoneAt;
      if (typeof prep.startA === "number") prep.startAOffset = Math.max(0, prep.startA - modelPrepStartAt);
      if (typeof prep.startB === "number") prep.startBOffset = Math.max(0, prep.startB - modelPrepStartAt);
      if (typeof prep.readyAt === "number") {
        var oStart = Math.max(prep.startAt, modelPrepStartAt);
        var oEnd = Math.min(prep.readyAt, modelPrepDoneAt);
        prep.overlapMs = Math.max(0, oEnd - oStart);
        prep.readyBeforeModel = prep.readyAt <= modelPrepDoneAt;
        prep.addedWaitMs = Math.max(0, prep.readyAt - modelPrepDoneAt);
      }
    }

    function resetSessionStats() {
      stats.createCount = 0;
      stats.workerCreateCount = 0;
      stats.useCount = 0;
      stats.reuseCount = 0;
      stats.restartCount = 0;
      stats.errorCount = 0;
      stats.abortedRpcCount = 0;
      stats.hasCreatedInSession = false;
      prep = null;
    }

    function snapshot() {
      return {
        state: state,
        generation: generation,
        active: !!(A && B && !A.isDead() && !B.isDead()),
        createCount: stats.createCount,
        workerCreateCount: stats.workerCreateCount,
        useCount: stats.useCount,
        reuseCount: stats.reuseCount,
        restartCount: stats.restartCount,
        errorCount: stats.errorCount,
        abortedRpcCount: stats.abortedRpcCount,
        pendingCount: pendingCount(),
        lastReason: lastReason,
        prep: clonePrep(prep)
      };
    }

    return {
      warm: warm,
      ensureReady: warm,
      acquire: acquire,
      release: release,
      dispose: dispose,
      pendingCount: pendingCount,
      getState: function () { return state; },
      recordModelOverlap: recordModelOverlap,
      resetSessionStats: resetSessionStats,
      snapshot: snapshot
    };
  }

  var api = { create: create };
  root.DspPool = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

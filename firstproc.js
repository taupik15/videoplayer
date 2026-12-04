/* firstproc.js (10.20.3)
   Diagnostik murni latensi proses pertama & Persistent DSP Worker Pool untuk jalur Spleeter + WebGPU + pipeline DSP-GPU.
   Tidak mengubah pemrosesan: modul ini hanya MENYIMPAN catatan waktu (FirstProc.newRecord) dan
   MENULIS teks laporan (FirstProc.report). Semua fungsi murni, tanpa DOM, supaya bisa diuji di Node.

   Pemisahan waktu (JANGAN mencampurkan tahap yang tumpang tindih menjadi total serial):
   1. Waktu persiapan model (unduh + buat sesi ONNX).
   2. Waktu pemanasan DSP Worker Pool (berjalan paralel saat persiapan model; diukur overlap & tambahan waktu tunggu).
   3. Waktu pemanasan WebGPU (warmSp di Worker model).
   4. Waktu pemrosesan audio per PIECE (T0 = saat runSpleeterPiecePipelined dimasuki).

   Semua "offset" dalam record PIECE adalah performance.now() - T0 di thread utama.
   Data yang tidak tersedia selalu ditulis "N/A (alasan)", bukan angka perkiraan. */
(function (root) {
  "use strict";
  var NA = "N/A";
  var SIGNIFICANT_MS = 50;

  function epochNow() {
    try {
      if (typeof performance !== "undefined" && performance.timeOrigin) return performance.timeOrigin + performance.now();
    } catch (e) {}
    return null;
  }
  function newRecord(run, p, samples, nWin) {
    return {
      run: run, p: p, samples: samples, nWin: nWin, ok: false,
      reused: null, acquireMs: null, createMs: null, totalMs: null,
      ping: { A: null, B: null }, poolPrep: null, poolStats: null, wins: []
    };
  }
  function win(rec, s) {
    var w = rec.wins[s];
    if (!w) w = rec.wins[s] = {};
    return w;
  }
  function isNum(x) { return typeof x === "number" && isFinite(x); }
  function ms(x) { return isNum(x) ? x : null; }
  function fmt(x) {
    if (!isNum(x)) return NA;
    var a = Math.abs(x);
    if (a >= 1000) return (x / 1000).toFixed(2).replace(".", ",") + " dtk";
    if (a >= 10) return Math.round(x) + " md";
    return x.toFixed(1).replace(".", ",") + " md";
  }
  function sub(a, b) { return isNum(a) && isNum(b) ? a - b : null; }
  function mean(arr) {
    var v = arr.filter(isNum);
    if (!v.length) return null;
    var s = 0;
    for (var i = 0; i < v.length; i++) s += v[i];
    return s / v.length;
  }
  function or(x, why) { return isNum(x) ? fmt(x) : NA + " (" + why + ")"; }
  function yn(v, why) {
    if (v === true) return "ya";
    if (v === false) return "tidak";
    return NA + " (" + why + ")";
  }

  /* Ukuran turunan satu bagian (PIECE). Semua null bila datanya tidak ada. */
  function derive(rec) {
    var w0 = rec.wins[0] || {};
    var pa = rec.ping && rec.ping.A, pb = rec.ping && rec.ping.B;
    var d = {
      reused: typeof rec.reused === "boolean" ? rec.reused : null,
      acquireMs: ms(rec.acquireMs),
      createMs: ms(rec.createMs),
      readyA: pa ? ms(pa.readyMs) : null,
      readyB: pb ? ms(pb.readyMs) : null,
      bootA: pa ? ms(pa.bootMs) : null,
      pingOutA: pa ? ms(pa.outMs) : null,
      pingBackA: pa ? ms(pa.backMs) : null,
      read0: sub(w0.stftSend, w0.stftLaunch),
      stftAt: ms(w0.stftReply),
      stftRound: sub(w0.stftReply, w0.stftSend),
      stftWork: ms(w0.stftMs),
      stftOut: ms(w0.stftOut),
      stftBack: ms(w0.stftBack),
      inferAt: ms(w0.inferEnd),
      inferRound: sub(w0.inferEnd, w0.inferStart),
      inferWork: isNum(w0.vocalMs) ? w0.vocalMs + (isNum(w0.guideMs) ? w0.guideMs : 0) : null,
      istftAt: ms(w0.istftReply),
      istftRound: sub(w0.istftReply, w0.istftLaunch),
      istftWork: ms(w0.istftMs),
      istftOut: ms(w0.istftOut),
      istftBack: ms(w0.istftBack),
      total: ms(rec.totalMs)
    };
    d.inferOverhead = sub(d.inferRound, d.inferWork);
    d.stftOverhead = sub(d.stftRound, d.stftWork);
    d.istftOverhead = sub(d.istftRound, d.istftWork);
    var rest = rec.wins.slice(1);
    d.restInferRound = mean(rest.map(function (w) { return sub(w && w.inferEnd, w && w.inferStart); }));
    d.restStftRound = mean(rest.map(function (w) { return sub(w && w.stftReply, w && w.stftSend); }));
    d.restIstftRound = mean(rest.map(function (w) { return sub(w && w.istftReply, w && w.istftLaunch); }));
    d.restN = rest.filter(function (w) { return w && isNum(w.inferEnd); }).length;
    return d;
  }

  /* Pembanding utama: proses (run) berikutnya yang terbaru; bila belum ada run kedua,
     ambil PIECE berikutnya (p > first.p) dalam run yang sama agar perbandingan antar-PIECE tetap terlihat. */
  function pickSubsequent(records, first) {
    var laterRun = records.filter(function (r) { return r.run !== first.run; });
    if (laterRun.length) {
      var maxRun = Math.max.apply(null, laterRun.map(function (r) { return r.run; }));
      var inRun = laterRun.filter(function (r) { return r.run === maxRun; });
      inRun.sort(function (a, b) { return a.p - b.p; });
      return inRun[0];
    }
    var laterPiece = records.filter(function (r) { return r.run === first.run && r.p > first.p; });
    if (laterPiece.length) {
      laterPiece.sort(function (a, b) { return a.p - b.p; });
      return laterPiece[0];
    }
    return null;
  }

  function fieldList(d) {
    return [
      ["ambil pool DSP", d.acquireMs], ["Worker A siap", d.readyA], ["Worker B siap", d.readyB],
      ["STFT pertama", d.stftAt], ["inferensi pertama", d.inferAt], ["ISTFT pertama", d.istftAt],
      ["total bagian", d.total], ["skrip Worker dimuat", d.bootA], ["pesan ke Worker", d.pingOutA]
    ];
  }

  function poolPrepLines(pool) {
    var L = [];
    var p = pool && pool.prep ? pool.prep : null;
    if (!p) {
      L.push("* " + NA + " (pool DSP belum disiapkan pada sesi model ini; hanya aktif untuk Spleeter + WebGPU penuh + saklar pipeline nyala)");
      return L;
    }
    var trig = p.trigger === "early" ? "paralel saat persiapan model" : "saat PIECE pertama (pipeline dinyalakan belakangan / restart)";
    L.push("* Pemicu persiapan pool: " + trig + (p.ok ? " · siap" : " · GAGAL (" + (p.error || "alasan tidak tercatat") + ")"));
    L.push("* Mulai pembuatan Worker A: offset " + or(p.startAOffset, "awal persiapan model tidak tercatat")
      + " · Worker B: offset " + or(p.startBOffset, "awal persiapan model tidak tercatat")
      + " · pembuatan sinkron: " + or(p.createMs, "tidak tercatat"));
    var pa = p.pingA, pb = p.pingB;
    L.push("* Worker A siap (handshake ping): " + or(pa && pa.readyMs, "ping A belum terjawab")
      + " · muat skrip " + or(pa && pa.bootMs, "jam Worker tidak tersedia")
      + " · pesan ke Worker " + or(pa && pa.outMs, "jam Worker tidak tersedia")
      + ", kembali " + or(pa && pa.backMs, "jam Worker tidak tersedia"));
    L.push("* Worker B siap (handshake ping): " + or(pb && pb.readyMs, "ping B belum terjawab")
      + " · muat skrip " + or(pb && pb.bootMs, "jam Worker tidak tersedia")
      + " · pesan ke Worker " + or(pb && pb.outMs, "jam Worker tidak tersedia")
      + ", kembali " + or(pb && pb.backMs, "jam Worker tidak tersedia"));
    L.push("* Total waktu sampai pool siap: " + or(p.totalMs, "pool belum selesai siap"));
    L.push("* Tumpang tindih dengan unduh/muat model & pemanasan WebGPU: " + or(p.overlapMs, "tidak berjalan paralel dengan persiapan model"));
    L.push("* Pool siap sebelum model selesai: " + yn(p.readyBeforeModel, "tidak diukur pada pemanasan paralel"));
    L.push("* Tambahan waktu tunggu persiapan model akibat pool DSP: "
      + (isNum(p.addedWaitMs) ? (p.addedWaitMs === 0 ? "0,0 md (tidak menambah waktu tunggu)" : fmt(p.addedWaitMs)) : NA + " (tidak diukur pada pemanasan paralel)"));
    return L;
  }

  function poolReuseLines(pool, records) {
    var L = [];
    if (!pool) {
      L.push("* " + NA + " (statistik pool DSP tidak tersedia)");
      return L;
    }
    var reusedNext = null;
    if (records && records.length >= 2) {
      reusedNext = records.slice(1).every(function (r) { return r.reused === true; });
    } else if (records && records.length === 1 && typeof records[0].reused === "boolean") {
      reusedNext = null;
    }
    L.push("* Status pool saat ini: " + (pool.state || NA) + (pool.lastReason ? " (terakhir: " + pool.lastReason + ")" : ""));
    L.push("* Worker dipakai ulang pada PIECE berikutnya: " + yn(reusedNext, records && records.length < 2 ? "belum ada PIECE berikutnya" : "status pakai ulang tidak tercatat"));
    L.push("* Jumlah pembuatan Worker dalam sesi model: " + (isNum(pool.workerCreateCount) ? pool.workerCreateCount + " Worker (" + pool.createCount + " pasang pool)" : NA));
    L.push("* Jumlah penggunaan Worker (PIECE): " + (isNum(pool.useCount) ? pool.useCount : NA)
      + (isNum(pool.reuseCount) ? " (" + pool.reuseCount + " kali memakai Worker yang sudah siap)" : ""));
    L.push("* Jumlah restart pool: " + (isNum(pool.restartCount) ? pool.restartCount : NA));
    L.push("* Jumlah error pool: " + (isNum(pool.errorCount) ? pool.errorCount : NA));
    L.push("* Jumlah RPC tertunda saat pool dilepas: " + (isNum(pool.abortedRpcCount) ? pool.abortedRpcCount : NA));
    return L;
  }

  function recordLines(rec, d, label) {
    var L = [];
    var noWin = "jendela pertama belum selesai";
    L.push("* Bagian: " + label + " · run #" + rec.run + ", bagian " + (rec.p + 1) + ", " + rec.nWin + " jendela, " + (rec.ok ? "selesai" : "TIDAK selesai (dihentikan/gagal)"));
    var poolMode = d.reused === true
      ? "dipakai ulang (sudah siap sebelum bagian dimulai)"
      : (d.reused === false ? "dibuat saat bagian dimulai" : NA + " (tidak tercatat)");
    L.push("* Pool DSP di bagian ini: " + poolMode + " · waktu tunggu ambil pool " + or(d.acquireMs, "tidak tercatat"));
    if (d.reused === false || isNum(d.createMs)) {
      L.push("* Worker creation (di dalam bagian ini): " + or(d.createMs, "0,0 md (dibuat saat persiapan model)"));
    }
    L.push("* Worker ready (handshake saat dibuat): A " + or(d.readyA, "ping tidak tercatat")
      + ", B " + or(d.readyB, "ping tidak tercatat")
      + " · muat skrip A " + or(d.bootA, "jam Worker tidak tersedia"));
    L.push("* First STFT response: offset " + or(d.stftAt, noWin)
      + " · baca audio " + or(d.read0, noWin) + " · bolak-balik ke Worker A " + or(d.stftRound, noWin)
      + " (hitung di Worker " + or(d.stftWork, noWin) + ", sisa " + or(d.stftOverhead, noWin) + ")");
    L.push("* First inference completed: offset " + or(d.inferAt, noWin)
      + " · bolak-balik ke Worker model " + or(d.inferRound, noWin)
      + " (inferensi di Worker " + or(d.inferWork, noWin) + ", sisa pesan/salinan " + or(d.inferOverhead, noWin) + ")");
    L.push("* First ISTFT completed: offset " + or(d.istftAt, noWin)
      + " · bolak-balik ke Worker B " + or(d.istftRound, noWin)
      + " (hitung di Worker " + or(d.istftWork, noWin) + ", sisa " + or(d.istftOverhead, noWin) + ")");
    L.push("* First segment total: " + or(d.total, "bagian belum selesai") + " (waktu pemrosesan audio dari masuk jalur pipeline sampai jendela terakhir ditulis; belum termasuk finishPiece)");
    if (rec.nWin > 1) {
      L.push("* Jendela ke-2 dst. (pembanding di bagian yang sama, " + d.restN + " jendela): inferensi " + or(d.restInferRound, "tidak ada jendela lain")
        + " · STFT " + or(d.restStftRound, "tidak ada jendela lain") + " · ISTFT " + or(d.restIstftRound, "tidak ada jendela lain"));
    } else {
      L.push("* Jendela ke-2 dst.: " + NA + " (bagian ini hanya satu jendela)");
    }
    return L;
  }

  function compare(first, sec, d1, d2) {
    var out = { lines: [], dominant: NA + " (belum ada bagian atau proses berikutnya di sesi halaman ini)", overhead: NA + " (belum ada bagian atau proses berikutnya di sesi halaman ini)", comparable: false };
    if (!sec) return out;
    var sameSamples = first.samples === sec.samples;
    var w1 = first.wins[0] || {}, w2 = sec.wins[0] || {};
    var sameW0 = isNum(w1.splits) && w1.splits === w2.splits;
    var totalDelta = sub(d1.total, d2.total);
    if (isNum(totalDelta) && sameSamples) {
      out.overhead = fmt(totalDelta) + " (" + fmt(d1.total) + " vs " + fmt(d2.total) + ", panjang bagian sama " + first.samples + " sampel)";
    } else if (isNum(totalDelta)) {
      out.overhead = NA + " (panjang bagian berbeda: " + first.samples + " vs " + sec.samples + " sampel; total tidak sebanding. Pakai berkas yang sama di kedua proses)";
    } else {
      out.overhead = NA + " (total bagian pertama atau pembanding tidak tercatat)";
    }
    if (!sameW0) {
      out.dominant = NA + " (jendela pertama tidak sebanding: jumlah split " + (isNum(w1.splits) ? w1.splits : "?") + " vs " + (isNum(w2.splits) ? w2.splits : "?") + ")";
      return out;
    }
    out.comparable = true;
    var stages = [
      ["ambil pool DSP", sub(d1.acquireMs, d2.acquireMs)],
      ["baca audio jendela pertama", sub(d1.read0, d2.read0)],
      ["STFT di Worker A (bolak-balik)", sub(d1.stftRound, d2.stftRound)],
      ["inferensi (bolak-balik)", sub(d1.inferRound, d2.inferRound)],
      ["ISTFT di Worker B (bolak-balik)", sub(d1.istftRound, d2.istftRound)]
    ];
    out.lines.push("* Selisih per tahap, jendela pertama (bagian pertama dikurangi pembanding; tahap saling tumpang tindih, JANGAN dijumlahkan):");
    stages.forEach(function (s) { out.lines.push("  - " + s[0] + ": " + (isNum(s[1]) ? (s[1] >= 0 ? "+" : "") + fmt(s[1]) : NA + " (tidak tercatat)")); });
    var best = null;
    stages.forEach(function (s) { if (isNum(s[1]) && (!best || s[1] > best[1])) best = s; });
    if (!best) out.dominant = NA + " (tidak ada tahap yang bisa dibandingkan)";
    else if (best[1] < SIGNIFICANT_MS) out.dominant = "tidak ada tahap dengan selisih berarti (terbesar " + best[0] + " +" + fmt(best[1]) + ", di bawah " + SIGNIFICANT_MS + " md)";
    else out.dominant = best[0] + " (+" + fmt(best[1]) + " pada jendela pertama; ini dugaan dari satu pasangan, bukan bukti. Ulangi minimal 3 kali)";
    return out;
  }

  /* env: { browser, device, ort, model, backend, reqThreads, actThreads, webgpu, isolated, pipeline,
            modelPrepMs, warm, dspPool }
     records: daftar record PIECE dalam urutan waktu. Hasil: array baris teks. */
  function report(env, records) {
    env = env || {}; records = records || [];
    var pool = env.dspPool || (records.length ? records[records.length - 1].poolStats : null);
    var L = [];
    var ver = (env && env.version) ? String(env.version) : "10.22.1";
    L.push("VideoPlayer " + ver + " — First Process & Persistent DSP Pool Diagnostic");
    L.push("");
    L.push("Environment:");
    L.push("* Browser: " + (env.browser || NA));
    L.push("* Device: " + (env.device || NA));
    L.push("* ONNX Runtime: " + (env.ort || NA));
    L.push("* Model: " + (env.model || NA));
    L.push("* Backend: " + (env.backend || NA));
    L.push("* Requested threads: " + (env.reqThreads != null ? env.reqThreads : NA));
    L.push("* Active threads: " + (env.actThreads != null ? env.actThreads : NA + " (belum ada sesi aktif)"));
    L.push("* WebGPU: " + (env.webgpu || NA));
    L.push("* crossOriginIsolated: " + (env.isolated != null ? env.isolated : NA));
    L.push("* Pipeline DSP-GPU: " + (env.pipeline || NA));
    L.push("* Waktu persiapan model (unduh + buat sesi ONNX): " + or(env.modelPrepMs, "belum ada sesi model aktif"));
    L.push("* Waktu pemanasan WebGPU: " + (env.warm || NA + " (belum berjalan atau tidak berlaku)"));
    L.push("");
    L.push("DSP Worker preparation:");
    poolPrepLines(pool).forEach(function (x) { L.push(x); });
    L.push("");
    L.push("DSP Worker reuse:");
    poolReuseLines(pool, records).forEach(function (x) { L.push(x); });
    L.push("");
    if (!records.length) {
      L.push("First process:");
      L.push("* " + NA + " (belum ada bagian yang diproses lewat pipeline DSP-GPU di sesi halaman ini; diagnostik ini hanya berlaku untuk Spleeter + WebGPU + saklar pipeline nyala)");
      L.push("");
      L.push("Subsequent process:");
      L.push("* " + NA + " (belum ada data)");
      L.push("");
      L.push("Comparison:");
      L.push("* First-process overhead: " + NA + " (belum ada data)");
      L.push("* Suspected dominant stage: " + NA + " (belum ada data)");
      L.push("* Diagnostic completeness: 0 dari 9 pengukuran (belum ada proses)");
      return L;
    }
    var first = records[0];
    var sec = pickSubsequent(records, first);
    var d1 = derive(first), d2 = sec ? derive(sec) : null;
    L.push("First process:");
    recordLines(first, d1, "bagian pertama sejak halaman dibuka").forEach(function (x) { L.push(x); });
    L.push("");
    L.push("Subsequent process:");
    if (sec) {
      var secLabel = sec.run !== first.run ? "proses berikutnya (terbaru)" : "bagian berikutnya (run yang sama)";
      recordLines(sec, d2, secLabel).forEach(function (x) { L.push(x); });
    } else {
      L.push("* " + NA + " (belum ada bagian atau proses kedua; jalankan lagi berkas yang sama tanpa memuat ulang halaman)");
    }
    L.push("");
    var c = compare(first, sec, d1, d2);
    L.push("Comparison:");
    L.push("* First-process overhead: " + c.overhead);
    c.lines.forEach(function (x) { L.push(x); });
    L.push("* Suspected dominant stage: " + c.dominant);
    var f1 = fieldList(d1), have = f1.filter(function (f) { return isNum(f[1]); }).length;
    var missing = f1.filter(function (f) { return !isNum(f[1]); }).map(function (f) { return f[0]; });
    L.push("* Diagnostic completeness: " + have + " dari " + f1.length + " pengukuran proses pertama"
      + (missing.length ? " (N/A: " + missing.join(", ") + ")" : "")
      + (sec ? "; pembanding " + fieldList(d2).filter(function (f) { return isNum(f[1]); }).length + " dari " + f1.length : "; pembanding belum ada"));
    L.push("* Catatan metode: waktu persiapan model, pemanasan DSP (paralel), pemanasan WebGPU, dan pemrosesan audio dilaporkan terpisah dan TIDAK dijumlahkan secara serial; Worker DSP persisten dipakai ulang antar-bagian dan antar-berkas selama sesi model tetap aktif.");
    if (records.length > 1) L.push("* Bagian tercatat di sesi halaman ini: " + records.length + " (laporan memakai bagian pertama dan satu pembanding)");
    return L;
  }

  var api = { newRecord: newRecord, win: win, epochNow: epochNow, report: report, derive: derive, compare: compare, fmt: fmt, pickSubsequent: pickSubsequent };
  root.FirstProc = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

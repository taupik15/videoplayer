/* firstproc.js (10.20.2)
   Diagnostik murni latensi proses pertama untuk jalur Spleeter + WebGPU + pipeline DSP-GPU.
   Tidak mengubah pemrosesan: modul ini hanya MENYIMPAN catatan waktu (FirstProc.newRecord / mark) dan
   MENULIS teks laporan (FirstProc.report). Semua fungsi murni, tanpa DOM, supaya bisa diuji di Node.

   Titik awal tunggal untuk satu bagian (record): T0 = saat runSpleeterPiecePipelined dimasuki, sebelum Worker DSP dibuat.
   Semua "offset" adalah performance.now() - T0 di thread utama. Tahap yang tumpang tindih (STFT jendela s+1 saat
   inferensi jendela s) TIDAK dijumlahkan menjadi durasi serial: tiap angka adalah offset dari T0 atau durasi satu
   tahap yang diukur sendiri-sendiri.

   Bentuk record:
   { run, p, samples, nWin, ok, createMs, totalMs,
     ping: { A: {readyMs, bootMs, outMs, backMs}, B: {...} },   // nilai null bila tidak terukur
     wins: [ { stftLaunch, stftSend, stftReply, stftMs, stftOut, stftBack,
               inferStart, inferEnd, vocalMs, guideMs,
               istftLaunch, istftReply, istftMs, istftOut, istftBack, writeEnd, splits } ] } */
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
    return { run: run, p: p, samples: samples, nWin: nWin, ok: false, createMs: null, totalMs: null, ping: { A: null, B: null }, wins: [] };
  }
  function win(rec, s) {
    var w = rec.wins[s];
    if (!w) w = rec.wins[s] = {};
    return w;
  }
  function isNum(x) { return typeof x === "number" && isFinite(x); }
  function ms(x) {
    if (!isNum(x)) return null;
    return x;
  }
  /* "1,25 dtk" untuk >= 1000 md, selain itu "123 md" (satu desimal di bawah 10 md). */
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

  /* Ukuran turunan satu bagian. Semua null bila datanya tidak ada. */
  function derive(rec) {
    var w0 = rec.wins[0] || {};
    var pa = rec.ping && rec.ping.A, pb = rec.ping && rec.ping.B;
    var d = {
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
    /* Pembanding di dalam bagian yang sama: jendela 2 dst. (sudah hangat) */
    var rest = rec.wins.slice(1);
    d.restInferRound = mean(rest.map(function (w) { return sub(w && w.inferEnd, w && w.inferStart); }));
    d.restStftRound = mean(rest.map(function (w) { return sub(w && w.stftReply, w && w.stftSend); }));
    d.restIstftRound = mean(rest.map(function (w) { return sub(w && w.istftReply, w && w.istftLaunch); }));
    d.restN = rest.filter(function (w) { return w && isNum(w.inferEnd); }).length;
    return d;
  }

  function pickSubsequent(records, first) {
    var later = records.filter(function (r) { return r.run !== first.run; });
    if (!later.length) return null;
    var maxRun = Math.max.apply(null, later.map(function (r) { return r.run; }));
    var inRun = later.filter(function (r) { return r.run === maxRun; });
    inRun.sort(function (a, b) { return a.p - b.p; });
    return inRun[0];
  }

  /* Daftar kolom yang dihitung untuk "Diagnostic completeness": [nama, nilai]. */
  function fieldList(d) {
    return [
      ["pembuatan Worker", d.createMs], ["Worker siap", d.readyA], ["STFT pertama", d.stftAt],
      ["inferensi pertama", d.inferAt], ["ISTFT pertama", d.istftAt], ["total bagian", d.total],
      ["skrip Worker dimuat", d.bootA], ["pesan ke Worker", d.pingOutA], ["pesan kembali", d.pingBackA]
    ];
  }

  function recordLines(rec, d, label) {
    var L = [];
    var noWin = "jendela pertama belum selesai";
    L.push("* Bagian: " + label + " · run #" + rec.run + ", bagian " + (rec.p + 1) + ", " + rec.nWin + " jendela, " + (rec.ok ? "selesai" : "TIDAK selesai (dihentikan/gagal)"));
    L.push("* Worker creation: " + or(d.createMs, "tidak tercatat") + " (dua Worker DSP, hanya sisi sinkron di thread utama)");
    L.push("* Worker ready: " + or(d.readyA, "ping tidak dijawab")
      + (isNum(d.readyA) ? " sejak dibuat (Worker B: " + fmt(d.readyB) + ")" : "")
      + " · muat skrip Worker " + or(d.bootA, "jam Worker tidak tersedia")
      + " · pesan ke Worker " + or(d.pingOutA, "jam Worker tidak tersedia") + ", kembali " + or(d.pingBackA, "jam Worker tidak tersedia"));
    L.push("* First STFT response: offset " + or(d.stftAt, noWin)
      + " · baca audio " + or(d.read0, noWin) + " · bolak-balik ke Worker " + or(d.stftRound, noWin)
      + " (hitung di Worker " + or(d.stftWork, noWin) + ", sisa " + or(d.stftOverhead, noWin) + ")");
    L.push("* First inference completed: offset " + or(d.inferAt, noWin)
      + " · bolak-balik ke Worker model " + or(d.inferRound, noWin)
      + " (inferensi di Worker " + or(d.inferWork, noWin) + ", sisa pesan/salinan " + or(d.inferOverhead, noWin) + ")");
    L.push("* First ISTFT completed: offset " + or(d.istftAt, noWin)
      + " · bolak-balik ke Worker " + or(d.istftRound, noWin)
      + " (hitung di Worker " + or(d.istftWork, noWin) + ", sisa " + or(d.istftOverhead, noWin) + ")");
    L.push("* First segment total: " + or(d.total, "bagian belum selesai") + " (dari masuk jalur pipeline sampai jendela terakhir ditulis; belum termasuk finishPiece)");
    if (rec.nWin > 1) {
      L.push("* Jendela ke-2 dst. (pembanding di bagian yang sama, " + d.restN + " jendela): inferensi " + or(d.restInferRound, "tidak ada jendela lain")
        + " · STFT " + or(d.restStftRound, "tidak ada jendela lain") + " · ISTFT " + or(d.restIstftRound, "tidak ada jendela lain"));
    } else {
      L.push("* Jendela ke-2 dst.: " + NA + " (bagian ini hanya satu jendela)");
    }
    return L;
  }

  /* Selisih tahap pertama vs berikutnya. Hanya bermakna bila bagian yang dibandingkan sebanding. */
  function compare(first, sec, d1, d2) {
    var out = { lines: [], dominant: NA + " (belum ada proses kedua di sesi halaman ini)", overhead: NA + " (belum ada proses kedua di sesi halaman ini)", comparable: false };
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
      out.overhead = NA + " (total bagian pertama atau kedua tidak tercatat)";
    }
    if (!sameW0) {
      out.dominant = NA + " (jendela pertama tidak sebanding: jumlah split " + (isNum(w1.splits) ? w1.splits : "?") + " vs " + (isNum(w2.splits) ? w2.splits : "?") + ")";
      return out;
    }
    out.comparable = true;
    var stages = [
      ["pembuatan Worker", sub(d1.createMs, d2.createMs)],
      ["Worker siap", sub(d1.readyA, d2.readyA)],
      ["baca audio jendela pertama", sub(d1.read0, d2.read0)],
      ["STFT di Worker (bolak-balik)", sub(d1.stftRound, d2.stftRound)],
      ["inferensi (bolak-balik)", sub(d1.inferRound, d2.inferRound)],
      ["ISTFT di Worker (bolak-balik)", sub(d1.istftRound, d2.istftRound)]
    ];
    out.lines.push("* Selisih per tahap, jendela pertama (proses pertama dikurangi proses berikutnya; tahap saling tumpang tindih, JANGAN dijumlahkan):");
    stages.forEach(function (s) { out.lines.push("  - " + s[0] + ": " + (isNum(s[1]) ? (s[1] >= 0 ? "+" : "") + fmt(s[1]) : NA + " (tidak tercatat)")); });
    var best = null;
    stages.forEach(function (s) { if (isNum(s[1]) && (!best || s[1] > best[1])) best = s; });
    if (!best) out.dominant = NA + " (tidak ada tahap yang bisa dibandingkan)";
    else if (best[1] < SIGNIFICANT_MS) out.dominant = "tidak ada tahap dengan selisih berarti (terbesar " + best[0] + " +" + fmt(best[1]) + ", di bawah " + SIGNIFICANT_MS + " md)";
    else out.dominant = best[0] + " (+" + fmt(best[1]) + " pada jendela pertama; ini dugaan dari satu pasangan proses, bukan bukti. Ulangi minimal 3 kali)";
    return out;
  }

  /* env: { browser, device, ort, model, backend, reqThreads, actThreads, webgpu, isolated, pipeline, warm }
     records: daftar record dalam urutan waktu. Hasil: array baris teks. */
  function report(env, records) {
    env = env || {}; records = records || [];
    var L = [];
    L.push("VideoPlayer 10.20.2 — First Process Diagnostic");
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
    if (env.warm) L.push("* Pemanasan WebGPU: " + env.warm);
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
    recordLines(first, d1, "proses pertama sejak halaman dibuka").forEach(function (x) { L.push(x); });
    L.push("");
    L.push("Subsequent process:");
    if (sec) recordLines(sec, d2, "proses berikutnya (terbaru)").forEach(function (x) { L.push(x); });
    else L.push("* " + NA + " (belum ada proses kedua; jalankan lagi berkas yang sama tanpa memuat ulang halaman)");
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
      + (sec ? "; proses berikutnya " + fieldList(d2).filter(function (f) { return isNum(f[1]); }).length + " dari " + f1.length : "; proses berikutnya belum ada"));
    L.push("* Catatan metode: semua offset dari titik awal yang sama (masuk jalur pipeline bagian itu); Worker DSP dibuat ulang tiap bagian, jadi biaya pembuatannya muncul di setiap bagian; angka satu pasangan proses belum cukup untuk menyimpulkan.");
    if (records.length > 1) L.push("* Bagian tercatat di sesi halaman ini: " + records.length + " (laporan memakai yang pertama dan satu pembanding)");
    return L;
  }

  var api = { newRecord: newRecord, win: win, epochNow: epochNow, report: report, derive: derive, compare: compare, fmt: fmt, pickSubsequent: pickSubsequent };
  root.FirstProc = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

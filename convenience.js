/* VideoPlayer v10.22.1 — kenyamanan fitur.
   Hanya logika murni (tanpa DOM, tanpa DSP). Jalur pemrosesan audio tidak disentuh;
   preset buatan pengguna hanya memilih opsi yang sudah ada di UI. */
(function (root) {
  "use strict";

  /* ---------- 1. Drag & drop / tempel: validasi tipe sama dengan <input accept> ---------- */
  var ACCEPT_EXT = /\.(mp4|mov|m4a|wav|mp3|aac|m4v|flac)$/i;
  function isAcceptedFile(f) {
    if (!f) return false;
    var t = String(f.type || "");
    return /^(audio|video)\//.test(t) || ACCEPT_EXT.test(String(f.name || ""));
  }
  function classifyFiles(files) {
    var ok = [], rejected = [];
    Array.prototype.slice.call(files || []).forEach(function (f) { (isAcceptedFile(f) ? ok : rejected).push(f); });
    return { accepted: ok, rejected: rejected };
  }
  function validUrl(text) {
    var s = String(text || "").trim();
    if (!s || /\s/.test(s) || s.length > 2048) return "";
    if (!/^https?:\/\//i.test(s)) return "";
    try {
      var u = new URL(s);
      if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || !u.hostname) return "";
      return u.href;
    } catch (e) { return ""; }
  }
  /* Isi clipboard: berkas diutamakan; bila tidak ada berkas, teks yang berupa URL valid. */
  function extractPaste(data) {
    var files = [];
    if (data && data.files && data.files.length) files = classifyFiles(data.files).accepted;
    var url = "";
    if (!files.length && data && typeof data.getData === "function") url = validUrl(data.getData("text"));
    return { files: files, url: url };
  }

  /* ---------- 2. Preset buatan pengguna: menyimpan model, thread, segmen, serta opsional WebGPU & pipeline ---------- */
  var PRESET_MAX = 20, PRESET_NAME_MAX = 24;
  function cleanPresetName(name) { return String(name == null ? "" : name).replace(/\s+/g, " ").trim().slice(0, PRESET_NAME_MAX); }
  function samePresetName(a, b) { return cleanPresetName(a).toLowerCase() === cleanPresetName(b).toLowerCase(); }
  function copyOptPerf(dst, src) {
    if (!src) return dst;
    if (src.webgpu === "0" || src.webgpu === "1") dst.webgpu = src.webgpu;
    if (src.spPipe === "0" || src.spPipe === "1") dst.spPipe = src.spPipe;
    if (src.spDepth === "2" || src.spDepth === "3") dst.spDepth = src.spDepth;
    if (src.uvrPipe === "0" || src.uvrPipe === "1") dst.uvrPipe = src.uvrPipe;
    if (src.uvrDepth === "2" || src.uvrDepth === "3") dst.uvrDepth = src.uvrDepth;
    if (src.kimMobileMode === "wasm-ext-4" || src.kimMobileMode === "wasm-ext-2" || src.kimMobileMode === "webgpu-force") {
      dst.kimMobileMode = src.kimMobileMode;
    }
    return dst;
  }
  function normalizePresets(raw) {
    var out = [];
    if (!Array.isArray(raw)) return out;
    raw.forEach(function (r) {
      if (!r || typeof r !== "object" || out.length >= PRESET_MAX) return;
      var name = cleanPresetName(r.name);
      if (!name || !r.model || !/^[1-8]$/.test(String(r.threads)) || r.piece == null) return;
      if (out.some(function (x) { return samePresetName(x.name, name); })) return;
      var o = { id: String(r.id || ("p" + out.length + Date.now())), name: name, model: String(r.model), threads: String(r.threads), piece: String(r.piece) };
      if (o.piece === "custom") o.custom = String(r.custom == null ? "3" : r.custom);
      copyOptPerf(o, r);
      out.push(o);
    });
    return out;
  }
  /* Simpan: nama sama (tanpa membedakan huruf besar/kecil) memperbarui preset lama. */
  var presetSeq = 0;
  function upsertPreset(list, preset) {
    var name = cleanPresetName(preset.name);
    if (!name) return { list: list, status: "empty" };
    var item = { id: preset.id || ("p" + Date.now().toString(36) + "_" + (++presetSeq).toString(36)), name: name, model: String(preset.model), threads: String(preset.threads), piece: String(preset.piece) };
    if (item.piece === "custom") item.custom = String(preset.custom == null ? "3" : preset.custom);
    copyOptPerf(item, preset);
    var next = list.slice(), idx = -1;
    next.forEach(function (x, i) { if (samePresetName(x.name, name)) idx = i; });
    if (idx >= 0) { item.id = next[idx].id; next[idx] = item; return { list: next, status: "updated", item: item }; }
    if (next.length >= PRESET_MAX) return { list: list, status: "full" };
    next.push(item);
    return { list: next, status: "added", item: item };
  }
  /* Perbarui preset yang sedang dipilih berdasarkan ID (termasuk bila namanya diganti). */
  function updatePresetById(list, id, preset) {
    var name = cleanPresetName(preset && preset.name);
    if (!name) return { list: list, status: "empty" };
    var next = (list || []).slice(), targetIdx = -1, conflictIdx = -1;
    next.forEach(function (x, i) {
      if (x.id === id) targetIdx = i;
      else if (samePresetName(x.name, name)) conflictIdx = i;
    });
    if (targetIdx < 0) return { list: list, status: "missing" };
    if (conflictIdx >= 0) return { list: list, status: "conflict" };
    var item = {
      id: id, name: name, model: String(preset.model),
      threads: String(preset.threads), piece: String(preset.piece)
    };
    if (item.piece === "custom") item.custom = String(preset.custom == null ? "3" : preset.custom);
    copyOptPerf(item, preset);
    next[targetIdx] = item;
    return { list: next, status: "updated", item: item };
  }
  function removePreset(list, id) { return list.filter(function (x) { return x.id !== id; }); }
  function presetMatch(list, sel) {
    var found = "";
    (list || []).forEach(function (p) {
      if (found) return;
      if (p.model !== sel.model || p.threads !== String(sel.threads) || p.piece !== String(sel.piece)) return;
      if (p.piece === "custom" && String(p.custom) !== String(sel.custom)) return;
      if (p.webgpu != null && sel.webgpu != null && p.webgpu !== String(sel.webgpu)) return;
      if (p.spPipe != null && sel.spPipe != null && p.spPipe !== String(sel.spPipe)) return;
      if (p.spDepth != null && sel.spDepth != null && p.spDepth !== String(sel.spDepth)) return;
      if (p.uvrPipe != null && sel.uvrPipe != null && p.uvrPipe !== String(sel.uvrPipe)) return;
      if (p.uvrDepth != null && sel.uvrDepth != null && p.uvrDepth !== String(sel.uvrDepth)) return;
      if (p.kimMobileMode != null && sel.kimMobileMode != null && p.kimMobileMode !== String(sel.kimMobileMode)) return;
      found = p.id;
    });
    return found;
  }
  function presetText(preset, modelLabel, pieceLabel, count, perfLabel) {
    if (!preset) {
      return count
        ? "Mode manual aktif. Pilih preset tersimpan, atau tekan Buat preset untuk menyimpan setelan ini."
        : "Belum ada preset tersimpan. Atur model & performa sesuai kebutuhan, lalu tekan Buat preset.";
    }
    return "Preset " + preset.name + " aktif: " + modelLabel + (perfLabel ? " · " + perfLabel : "") + " · " + preset.threads + " thread · Segmen " + pieceLabel + ".";
  }

  /* ---------- 3. Pemutar hasil: putar berurutan, ulang bagian ---------- */
  function nextPlayback(count, current, opts) {
    if (!(current >= 0) || !(count > 0)) return { action: "stop" };
    if (opts && opts.loop) return { action: "replay", index: current };
    if (opts && opts.autoNext && current + 1 < count) return { action: "play", index: current + 1 };
    return { action: "stop" };
  }
  var RATES = [0.75, 1, 1.25, 1.5, 2];
  function cleanRate(v) { v = Number(v); return RATES.indexOf(v) >= 0 ? v : 1; }

  /* ---------- 4. A/B asli vs vokal: posisi waktu tersinkron pada garis waktu berkas ---------- */
  function absoluteTime(rec, t) { return (rec ? rec.startSec : 0) + (t || 0); }
  function locatePiece(pieces, absSec) {
    if (!pieces || !pieces.length) return null;
    for (var i = 0; i < pieces.length; i++) {
      if (absSec >= pieces[i].startSec && absSec < pieces[i].endSec) return { index: i, offset: absSec - pieces[i].startSec };
    }
    var last = pieces[pieces.length - 1];
    if (absSec >= last.endSec) return { index: pieces.length - 1, offset: Math.max(0, last.endSec - last.startSec - 0.05) };
    return { index: 0, offset: 0 };
  }

  /* ---------- 5. Antrean batch: urutan dan ringkasan ---------- */
  function moveItem(arr, from, to) {
    if (from === to || from < 0 || to < 0 || from >= arr.length || to >= arr.length) return arr;
    var item = arr.splice(from, 1)[0];
    arr.splice(to, 0, item);
    return arr;
  }
  function summarizeBatch(names, results) {
    var by = {};
    (results || []).forEach(function (r) { by[r.name + "#" + r.idx] = r; });
    var lines = [], ok = 0, fail = 0, skipped = 0;
    names.forEach(function (name, i) {
      var r = by[name + "#" + i];
      var s = r ? r.status : "skip";
      if (s === "ok") ok++; else if (s === "fail") fail++; else skipped++;
      var label = s === "ok" ? "berhasil" : (s === "fail" ? "gagal" : "dilewati");
      lines.push((i + 1) + ". " + name + " — " + label + (r && r.note ? ": " + r.note : ""));
    });
    return { ok: ok, fail: fail, skipped: skipped, text: "Ringkasan: " + ok + " berhasil, " + fail + " gagal, " + skipped + " dilewati.\n" + lines.join("\n") };
  }

  /* ---------- 6. Pesan galat ramah ---------- */
  var HINTS = [
    { id: "memori", re: /out of memory|kehabisan memori|allocation failed|memory access out of bounds|RangeError: Array buffer|Invalid typed array length/i,
      hint: "Memori perangkat habis. Tutup tab/aplikasi lain, muat ulang halaman, pakai 1 thread dan segmen lebih pendek (mis. 1 menit), lalu coba lagi." },
    { id: "kuota", re: /quota|kuota|ruang (penyimpanan|origin)|QuotaExceeded|disk full|NotReadableError/i,
      hint: "Ruang penyimpanan browser tidak cukup. Hapus berkas besar di perangkat, ekspor hasil yang sudah ada, lalu muat ulang dan coba lagi." },
    { id: "format", re: /tidak didukung|unsupported|EncodingError|decode|trek audio|noaudio|tidak ada audio|bukan (MP4|WAV|audio)|format (berkas )?tidak/i,
      hint: "Format berkas tidak bisa dibaca. Coba ubah ke MP3, M4A/AAC, WAV, atau MP4/MOV standar, lalu pilih ulang." },
    { id: "jaringan", re: /Failed to fetch|NetworkError|Load failed|API Petik|Petik|Cobalt|batas waktu|timeout|HTTP 5\d\d|HTTP 429|belum dapat dipastikan aktif/i,
      hint: "Layanan tautan (Petik/Cobalt) sedang tidak tersedia atau lambat. Server gratis bisa perlu waktu bangun; tunggu sebentar lalu coba lagi, atau pilih berkas dari perangkat." }
  ];
  function friendlyHint(message) {
    var m = String(message || "");
    if (!m) return null;
    for (var i = 0; i < HINTS.length; i++) if (HINTS[i].re.test(m)) return { id: HINTS[i].id, text: HINTS[i].hint };
    return null;
  }

  var api = {
    isAcceptedFile: isAcceptedFile, classifyFiles: classifyFiles, validUrl: validUrl, extractPaste: extractPaste,
    PRESET_MAX: PRESET_MAX, PRESET_NAME_MAX: PRESET_NAME_MAX, cleanPresetName: cleanPresetName, normalizePresets: normalizePresets,
    upsertPreset: upsertPreset, updatePresetById: updatePresetById, removePreset: removePreset, presetMatch: presetMatch, presetText: presetText,
    nextPlayback: nextPlayback, RATES: RATES, cleanRate: cleanRate,
    absoluteTime: absoluteTime, locatePiece: locatePiece,
    moveItem: moveItem, summarizeBatch: summarizeBatch, friendlyHint: friendlyHint
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.VPConvenience = api;
})(typeof self !== "undefined" ? self : this);

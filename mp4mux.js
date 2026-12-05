/* Ganti audio di MP4/MOV tanpa ffmpeg dan tanpa encode ulang video.
   Berkas asli (blok mdat) disalin apa adanya sebagai potongan Blob, jadi tidak
   dibaca ke memori. Yang ditulis ulang hanya ftyp dan moov (kecil), plus trek
   audio AAC baru yang ditaruh di mdat tambahan di akhir berkas. */
(function (root) {
"use strict";
var X = (typeof require !== "undefined" && typeof module !== "undefined") ? require("./exporter.js") : root.Exporter;

var VIDEO_OK = ["avc1", "avc3", "hvc1", "hev1", "dvh1", "dvhe", "vp09"];
var CONTAINERS = { trak: 1, mdia: 1, minf: 1, stbl: 1 };

function tp(u, o) { return String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]); }
function rd32(u, o) { return ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0; }
function wr32(u, o, v) { u[o] = (v >>> 24) & 255; u[o + 1] = (v >>> 16) & 255; u[o + 2] = (v >>> 8) & 255; u[o + 3] = v & 255; }

/* Daftar box di u[s..e): [{type, start, hdr, end}] */
function list(u, s, e) {
  var out = [];
  while (s + 8 <= e) {
    var z = rd32(u, s), h = 8;
    if (z === 1) {
      if (s + 16 > e) break;
      z = rd32(u, s + 8) * 4294967296 + rd32(u, s + 12);
      h = 16;
    } else if (z === 0) z = e - s;
    if (z < h || s + z > e) break;
    out.push({ type: tp(u, s + 4), start: s, hdr: h, end: s + z });
    s += z;
  }
  return out;
}
function child(u, box, type) {
  var l = list(u, box.start + box.hdr, box.end);
  for (var i = 0; i < l.length; i++) if (l[i].type === type) return l[i];
  return null;
}

/* Daftar box top-level dari Blob, hanya header yang dibaca. */
async function topLevel(file) {
  var out = [], pos = 0;
  while (pos + 8 <= file.size) {
    var u = new Uint8Array(await file.slice(pos, pos + 16).arrayBuffer());
    var z = rd32(u, 0), h = 8;
    if (z === 1) {
      if (u.byteLength < 16) throw new Error("Header box MP4 64-bit terpotong.");
      z = rd32(u, 8) * 4294967296 + rd32(u, 12); h = 16;
    } else if (z === 0) z = file.size - pos;
    if (!Number.isSafeInteger(z) || z < h || z > file.size - pos) throw new Error("Ukuran box MP4 tidak valid pada offset " + pos + ".");
    out.push({ type: tp(u, 4), start: pos, hdr: h, end: pos + z });
    pos += z;
  }
  if (pos !== file.size) throw new Error("Struktur box MP4 terpotong pada akhir berkas.");
  return out;
}

function trakInfo(moov, tr) {
  var mdia = child(moov, tr, "mdia");
  var hd = mdia && child(moov, mdia, "hdlr");
  var handler = (hd && hd.start + hd.hdr + 12 <= hd.end) ? tp(moov, hd.start + hd.hdr + 8) : "";
  var codec = "";
  var minf = mdia && child(moov, mdia, "minf");
  var stbl = minf && child(moov, minf, "stbl");
  var sd = stbl && child(moov, stbl, "stsd");
  if (sd && sd.start + sd.hdr + 16 <= sd.end) codec = tp(moov, sd.start + sd.hdr + 12);
  return { handler: handler, codec: codec };
}

/* Analisis berkas. Hasil: { ok, reason, ... }. Tidak membaca mdat. */
async function analyze(file) {
  var top = await topLevel(file);
  var moovB = null, ftypB = null, mdats = [], frag = false;
  top.forEach(function (b) {
    if (b.type === "moov" && !moovB) moovB = b;
    else if (b.type === "ftyp" && !ftypB) ftypB = b;
    else if (b.type === "mdat") mdats.push(b);
    else if (b.type === "moof") frag = true;
  });
  if (!moovB) return { ok: false, reason: "Bukan MP4/MOV (tidak ada moov)." };
  if (frag) return { ok: false, reason: "MP4 terfragmentasi belum didukung untuk digabung." };
  if (!mdats.length) return { ok: false, reason: "Data media (mdat) tidak ditemukan." };
  var moov = new Uint8Array(await file.slice(moovB.start, moovB.end).arrayBuffer());
  var ftyp = ftypB ? new Uint8Array(await file.slice(ftypB.start, ftypB.end).arrayBuffer()) : null;
  var root0 = { start: 0, hdr: moovB.hdr, end: moov.length };
  var kids = list(moov, root0.start + root0.hdr, root0.end);
  var mvhd = null, traks = [], mvex = false;
  kids.forEach(function (k) {
    if (k.type === "mvhd") mvhd = k;
    else if (k.type === "trak") traks.push(k);
    else if (k.type === "mvex") mvex = true;
  });
  if (mvex) return { ok: false, reason: "MP4 terfragmentasi belum didukung untuk digabung." };
  if (!mvhd) return { ok: false, reason: "mvhd tidak ditemukan." };
  var ver = moov[mvhd.start + mvhd.hdr];
  var tsOff = mvhd.start + mvhd.hdr + (ver === 1 ? 20 : 12);
  var movieTs = rd32(moov, tsOff);
  if (!movieTs) return { ok: false, reason: "Skala waktu mvhd nol atau tidak valid." };
  var durSec = ver === 1
    ? (rd32(moov, tsOff + 4) * 4294967296 + rd32(moov, tsOff + 8)) / movieTs
    : rd32(moov, tsOff + 4) / movieTs;
  if (!isFinite(durSec) || durSec <= 0) return { ok: false, reason: "Durasi MP4/MOV tidak valid." };
  var info = { ok: true, file: file, moov: moov, moovBox: moovB, ftyp: ftyp, kids: kids, mvhd: mvhd, traks: traks,
    movieTs: movieTs, durSec: durSec, tracks: [] };
  var vcodec = "", hasAudio = false, hasVideo = false;
  traks.forEach(function (t) {
    var ti = trakInfo(moov, t);
    info.tracks.push(ti);
    if (ti.handler === "vide" && !hasVideo) { hasVideo = true; vcodec = ti.codec; }
    if (ti.handler === "soun") hasAudio = true;
  });
  info.hasAudio = hasAudio;
  info.videoCodec = vcodec;
  info.brand = (ftyp && ftyp.length >= 12) ? tp(ftyp, 8) : "";
  var bs = Infinity, be = 0;
  mdats.forEach(function (m) { bs = Math.min(bs, m.start); be = Math.max(be, m.end); });
  if (moovB.start >= bs && moovB.end <= be) {
    info.ok = false;
    info.reason = "Struktur MP4 memiliki moov di antara dua mdat sehingga tidak bisa di-remux langsung. Ekspor audionya saja.";
    return info;
  }
  info.blockStart = bs; info.blockEnd = be;
  if (!hasVideo) { info.ok = false; info.reason = "Berkas ini tidak punya trek video."; return info; }
  if (VIDEO_OK.indexOf(vcodec) < 0) {
    info.ok = false;
    info.reason = "Kodek video '" + vcodec.trim() + "' belum didukung untuk remux tanpa encode ulang. Audio vokal tetap bisa diekspor.";
  } else if (vcodec === "vp09" && info.brand && /^qt\s/.test(info.brand)) {
    info.ok = false;
    info.reason = "Sumber MOV memakai VP9. VP9 hanya diizinkan untuk remux MP4; ubah sumber ke MP4 yang kompatibel atau ekspor audionya saja.";
  }
  return info;
}

/* Tambah delta ke semua offset stco/co64 di dalam salinan trak (panjang tidak berubah). */
function shiftOffsets(trak, delta) {
  function walk(s, e) {
    var l = list(trak, s, e);
    for (var i = 0; i < l.length; i++) {
      var b = l[i], bs = b.start + b.hdr;
      if (CONTAINERS[b.type]) walk(bs, b.end);
      else if (b.type === "stco") {
        if (bs + 8 > b.end) throw new Error("Tabel offset stco terpotong.");
        var n = rd32(trak, bs + 4);
        if (bs + 8 + n * 4 > b.end) throw new Error("Jumlah entri stco melebihi ukuran box.");
        for (var k = 0; k < n; k++) {
          var v = rd32(trak, bs + 8 + k * 4) + delta;
          if (v < 0 || v > 4294967295) throw new Error("Offset sampel di luar 4 GB. Berkas ini butuh co64 dan belum didukung.");
          wr32(trak, bs + 8 + k * 4, v);
        }
      } else if (b.type === "co64") {
        if (bs + 8 > b.end) throw new Error("Tabel offset co64 terpotong.");
        var n2 = rd32(trak, bs + 4);
        if (bs + 8 + n2 * 8 > b.end) throw new Error("Jumlah entri co64 melebihi ukuran box.");
        for (var k2 = 0; k2 < n2; k2++) {
          var o = bs + 8 + k2 * 8;
          var v2 = rd32(trak, o) * 4294967296 + rd32(trak, o + 4) + delta;
          if (v2 < 0) throw new Error("Offset sampel tidak valid.");
          wr32(trak, o, Math.floor(v2 / 4294967296));
          wr32(trak, o + 4, v2 % 4294967296);
        }
      }
    }
  }
  walk(0, trak.length);
}

function ftypFor(info, brand) {
  var b = X.box, s4 = X.str4, u32 = X.u32;
  if (brand === "mov") return b("ftyp", s4("qt  "), u32(0), s4("qt  "));
  if (brand === "mp4") return b("ftyp", s4("mp42"), u32(0), s4("isom"), s4("mp42"));
  if (info.ftyp) return info.ftyp;
  return b("ftyp", s4("mp42"), u32(0), s4("isom"), s4("mp42"));
}

/* Perkiraan ukuran hasil: blok mdat asli + moov baru + audio baru. Audio lama tetap
   ada di blok asli (tidak dibuang), jadi hasil selalu sedikit lebih besar dari sumber. */
function estimate(info, kbps, sr) {
  var secs = info.durSec, n = Math.ceil(secs * (sr || 44100) / 1024);
  var audio = Math.round(kbps * 125 * secs);
  var moovNew = info.moov.length + 700 + n * 4;
  var total = 28 + moovNew + (info.blockEnd - info.blockStart) + 8 + audio;
  return { bytes: total, tooBig: total > 4294967295 - 65536 };
}

/* audio: { frames: [Uint8Array], asc, sr, priming, shiftMs }. brand: "mp4" | "mov" | "same".
   Mengembalikan { blob, ext, bytes }. */
function remux(info, audio, brand) {
  if (!info.ok) throw new Error(info.reason || "Berkas tidak bisa digabung.");
  if (info.videoCodec === "vp09" && brand === "mov") throw new Error("VP9 dipertahankan tanpa encode ulang hanya dalam kontainer MP4. Pilih MP4 atau Sama dengan sumber.");
  if (!audio.frames || !audio.frames.length) throw new Error("Audio hasil kosong.");
  var moov = info.moov;
  var ftyp = ftypFor(info, brand || "same");
  var useMov = brand === "mov" || (brand !== "mp4" && /^qt/.test(info.brand));
  var aopts = { priming: audio.priming || 0, shiftMs: audio.shiftMs || 0, qt: useMov, chunkFrames: Math.max(1, Math.round((audio.sr || 44100) * 2 / 1024)) };
  var maxId = 0;
  var keptRanges = [];
  info.traks.forEach(function (t, i) {
    var tk = child(moov, t, "tkhd");
    if (tk && tk.start + tk.hdr + 24 <= tk.end) {
      var ver = moov[tk.start + tk.hdr];
      var id = rd32(moov, tk.start + tk.hdr + (ver === 1 ? 20 : 12));
      if (id > maxId) maxId = id;
    }
    if (info.tracks[i].handler !== "soun") keptRanges.push(t);
  });
  var newId = maxId + 1;
  var blockLen = info.blockEnd - info.blockStart;

  function build(delta, audioOff) {
    var parts = [];
    info.kids.forEach(function (k) {
      if (k.type === "trak") {
        var idx = info.traks.indexOf(k);
        if (info.tracks[idx].handler === "soun") return;
        var copy = moov.slice(k.start, k.end);
        shiftOffsets(copy, delta);
        parts.push(copy);
      } else if (k.type === "mvhd") {
        var m = moov.slice(k.start, k.end);
        wr32(m, m.length - 4, newId + 1);
        parts.push(m);
      } else parts.push(moov.slice(k.start, k.end));
    });
    parts.push(X.trakBox(audio.frames, audio.asc, audio.sr, newId, info.movieTs, audioOff, aopts));
    return X.box.apply(null, ["moov"].concat(parts));
  }
  var probe = build(0, 0);
  var newStart = ftyp.length + probe.length;
  var delta = newStart - info.blockStart;
  var audioOff = newStart + blockLen + 8;
  if (audioOff > 4294967295) throw new Error("Hasil lebih dari 4 GB, belum didukung.");
  var moovNew = build(delta, audioOff);
  var total = 0, i;
  for (i = 0; i < audio.frames.length; i++) total += audio.frames[i].length;
  if (!Number.isSafeInteger(total) || total > 0xffffffff - 8 || audioOff + 8 + total > 0xffffffff) {
    throw new Error("Hasil MP4/MOV melewati batas offset/ukuran 4 GB yang didukung.");
  }
  var head = new Uint8Array(8);
  wr32(head, 0, total + 8);
  head.set(X.str4("mdat"), 4);
  /* Ribuan Uint8Array kecil dijadikan Blob terpisah membuat Safari lambat/macet saat membaca
     hasil gabungan. Frame AAC digabung menjadi potongan ~1 MB; urutan dan isi byte tetap sama. */
  var packed = [], group = [], groupBytes = 0, GROUP_MAX = 1048576, gi, gj;
  function flushGroup() {
    if (!group.length) return;
    var buf = new Uint8Array(groupBytes), at = 0;
    for (gj = 0; gj < group.length; gj++) { buf.set(group[gj], at); at += group[gj].length; }
    packed.push(buf); group = []; groupBytes = 0;
  }
  for (gi = 0; gi < audio.frames.length; gi++) {
    group.push(audio.frames[gi]); groupBytes += audio.frames[gi].length;
    if (groupBytes >= GROUP_MAX) flushGroup();
  }
  flushGroup();
  var blob = new Blob([ftyp, moovNew, info.file.slice(info.blockStart, info.blockEnd), head].concat(packed),
    { type: useMov ? "video/quicktime" : "video/mp4" });
  return { blob: blob, ext: useMov ? "mov" : "mp4", bytes: blob.size };
}

var api = { analyze: analyze, remux: remux, estimate: estimate, VIDEO_OK: VIDEO_OK };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.Mp4Mux = api;
})(typeof self !== "undefined" ? self : this);

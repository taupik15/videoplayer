/* Ekspor hasil: pecahan durasi, format WAV / MP3 / AAC (M4A), bitrate.
   Tidak menyentuh inferensi. Membaca pecahan PCM 16-bit stereo 44.100 Hz
   yang sudah jadi, lalu menulis berkas keluaran satu per satu. */
(function (root) {
"use strict";

var SR_IN = 44100;
var HEAD = 44;

function wavHeader(frames, sr) {
  var dataBytes = frames * 4;
  if (!Number.isSafeInteger(dataBytes) || dataBytes < 0 || dataBytes > 0xffffffff - 36) {
    throw new Error("Ukuran WAV melampaui batas 4 GB standar RIFF 32-bit. Gunakan fitur pecah segmen atau format M4A/MP3.");
  }
  var buf = new ArrayBuffer(44);
  var v = new DataView(buf);
  function w(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
  w(0, "RIFF"); v.setUint32(4, 36 + dataBytes, true); w(8, "WAVE");
  w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, dataBytes, true);
  return buf;
}

/* Stateful windowed-sinc low-pass resampler for stereo Int16.
   A Blackman-windowed sinc suppresses frequencies above the new Nyquist
   frequency before decimation. The 16-frame tail is carried across chunks. */
function makeResampler(inSr, outSr) {
  if (!(inSr > 0 && outSr > 0)) throw new Error("Sample rate tidak valid.");
  if (inSr === outSr) return Object.assign(function (chunk) { return chunk.slice(); }, { flush: function () { return new Int16Array(0); } });
  var ratio = inSr / outSr;
  var radius = 16;
  var cutoff = Math.min(1, outSr / inSr) * 0.94;
  var carry = new Int16Array(0);
  var pos = 0;
  function sinc(x) { return Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x); }
  function process(chunk, final) {
    var inp = new Int16Array(carry.length + (chunk ? chunk.length : 0));
    inp.set(carry, 0);
    if (chunk) inp.set(chunk, carry.length);
    var nIn = inp.length >> 1;
    var cap = Math.ceil((nIn + radius) / ratio) + 4;
    var out = new Int16Array(Math.max(8, cap * 2));
    var o = 0;
    while (final ? pos < nIn : pos + radius < nIn) {
      var center = Math.floor(pos), sumL = 0, sumR = 0, weightSum = 0;
      for (var k = -radius + 1; k <= radius; k++) {
        var idx = center + k;
        var bounded = idx < 0 ? 0 : (idx >= nIn ? nIn - 1 : idx);
        var x = pos - (center + k);
        var ax = Math.abs(x);
        if (ax >= radius) continue;
        var win = 0.42 + 0.5 * Math.cos(Math.PI * x / radius) + 0.08 * Math.cos(2 * Math.PI * x / radius);
        var w = cutoff * sinc(cutoff * x) * win;
        sumL += inp[bounded * 2] * w;
        sumR += inp[bounded * 2 + 1] * w;
        weightSum += w;
      }
      if (Math.abs(weightSum) > 1e-12) { sumL /= weightSum; sumR /= weightSum; }
      out[o++] = Math.max(-32768, Math.min(32767, Math.round(sumL)));
      out[o++] = Math.max(-32768, Math.min(32767, Math.round(sumR)));
      pos += ratio;
    }
    if (final) {
      carry = new Int16Array(0);
      pos = 0;
    } else {
      var used = Math.max(0, Math.min(nIn, Math.floor(pos) - radius));
      carry = inp.slice(used * 2);
      pos -= used;
    }
    return out.subarray(0, o);
  }
  var run = function (chunk) { return process(chunk, false); };
  run.flush = function () { return process(null, true); };
  return run;
}

function resampleFloat(src, from, to) {
  if (!(from > 0 && to > 0)) throw new Error("Sample rate tidak valid.");
  if (from === to) return src.slice();
  var radius = 16, cutoff = Math.min(1, to / from) * 0.94;
  var ratio = from / to, n = Math.round(src.length / ratio);
  var out = new Float32Array(n);
  function sinc(x) { return Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x); }
  for (var i = 0; i < n; i++) {
    var pos = i * ratio, center = Math.floor(pos), sum = 0, weights = 0;
    for (var k = -radius + 1; k <= radius; k++) {
      var idx = center + k, x = pos - idx, ax = Math.abs(x);
      if (ax >= radius) continue;
      idx = Math.max(0, Math.min(src.length - 1, idx));
      var win = 0.42 + 0.5 * Math.cos(Math.PI * x / radius) + 0.08 * Math.cos(2 * Math.PI * x / radius);
      var w = cutoff * sinc(cutoff * x) * win;
      sum += src[idx] * w; weights += w;
    }
    out[i] = weights ? sum / weights : 0;
  }
  return out;
}

/* ---------- Muxer M4A (AAC-LC mentah -> MP4) ---------- */
function u32(n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }
function u16(n) { return [(n >>> 8) & 255, n & 255]; }
function str4(s) { return [s.charCodeAt(0), s.charCodeAt(1), s.charCodeAt(2), s.charCodeAt(3)]; }
function toBytes(x) {
  if (x instanceof Uint8Array) return x;
  return Uint8Array.from(x);
}
function box(type) {
  var parts = [];
  var len = 8;
  for (var i = 1; i < arguments.length; i++) {
    var p = toBytes(arguments[i]);
    parts.push(p);
    len += p.length;
  }
  var out = new Uint8Array(len);
  out.set(u32(len), 0);
  out.set(str4(type), 4);
  var o = 8;
  for (var k = 0; k < parts.length; k++) { out.set(parts[k], o); o += parts[k].length; }
  return out;
}
function zeros(n) { var a = []; for (var i = 0; i < n; i++) a.push(0); return a; }
function cat(list) {
  var n = 0, i;
  for (i = 0; i < list.length; i++) n += list[i].length;
  var out = new Uint8Array(n), o = 0;
  for (i = 0; i < list.length; i++) { out.set(list[i], o); o += list[i].length; }
  return out;
}
var SR_TABLE = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
function makeAsc(sr, ch) {
  var idx = SR_TABLE.indexOf(sr);
  if (idx < 0) throw new Error("Sample rate " + sr + " tidak ada di tabel AAC.");
  var v = (2 << 11) | (idx << 7) | (ch << 3);
  return Uint8Array.of((v >> 8) & 255, v & 255);
}

var MATRIX = [].concat(u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000));

/* Delay priming encoder AAC (AudioToolbox/Safari) dalam sampel. */
var AAC_PRIMING = 2112;
function pascal(t) { var a = [t.length]; for (var i = 0; i < t.length; i++) a.push(t.charCodeAt(i)); return a; }

/* Trek audio AAC. movieTs = skala waktu mvhd (untuk durasi tkhd), offset = posisi data di berkas.
   opts: { priming: sampel awal yang dibuang lewat elst, shiftMs: geser audio (+ = lebih lambat),
           qt: gaya QuickTime (hdlr mhlr/dhlr) untuk berkas .mov }.
   Mengembalikan { trak, movDur } supaya pemanggil bisa mengisi durasi mvhd. */
function trakBoxEx(frames, asc, sr, trackId, movieTs, offset, opts) {
  opts = opts || {};
  var n = frames.length, i;
  var dur = n * 1024;
  var bytes = 0, maxF = 0;
  for (i = 0; i < n; i++) { bytes += frames[i].length; if (frames[i].length > maxF) maxF = frames[i].length; }
  var avgBps = Math.round(bytes * 8 / (dur / sr));
  var maxBps = Math.round(maxF * 8 * sr / 1024);

  /* Edit list: buang priming, dan geser audio kalau diminta. */
  var priming = Math.max(0, opts.priming | 0);
  var shift = Math.round((opts.shiftMs || 0) / 1000 * sr);
  var delay = shift > 0 ? shift : 0;
  var mediaStart = Math.min(dur - 1024, priming + (shift < 0 ? -shift : 0));
  if (mediaStart < 0) mediaStart = 0;
  var segDur = Math.round((dur - mediaStart) / sr * movieTs);
  var emptyDur = Math.round(delay / sr * movieTs);
  var movDur = segDur + emptyDur;
  var edts = [];
  if (mediaStart > 0 || delay > 0) {
    var ents = [], cnt = 0;
    if (delay > 0) { ents = ents.concat(u32(emptyDur), u32(0xffffffff), u32(0x00010000)); cnt++; }
    ents = ents.concat(u32(segDur), u32(mediaStart), u32(0x00010000)); cnt++;
    edts = [box("edts", box("elst", [].concat(u32(0), u32(cnt), ents)))];
  }

  var tkhd = box("tkhd", [].concat(u32(3), u32(0), u32(0), u32(trackId), u32(0), u32(movDur), zeros(8), u16(0), u16(0), u16(0x0100), u16(0), MATRIX, u32(0), u32(0)));
  var mdhd = box("mdhd", [].concat(u32(0), u32(0), u32(0), u32(sr), u32(dur), u16(0x55c4), u16(0)));
  var hdlr = opts.qt
    ? box("hdlr", [].concat(u32(0), str4("mhlr"), str4("soun"), u32(0), u32(0), u32(0), pascal("SoundHandler")))
    : box("hdlr", [].concat(u32(0), u32(0), str4("soun"), zeros(12), Array.from("SoundHandler").map(function (c) { return c.charCodeAt(0); }), [0]));
  var smhd = box("smhd", [].concat(u32(0), u16(0), u16(0)));
  var dref = box("dref", [].concat(u32(0), u32(1)), box("url ", u32(1)));
  var dinf = box("dinf", dref);
  var dsi = [0x05, asc.length].concat(Array.from(asc));
  var dcd = [0x04, 13 + dsi.length, 0x40, 0x15, 0, 0, 0].concat(u32(maxBps), u32(avgBps), dsi);
  var slc = [0x06, 1, 0x02];
  var esd = [0x03, 3 + dcd.length + slc.length, 0, 0, 0].concat(dcd, slc);
  var esds = box("esds", u32(0), esd);
  var mp4a = box("mp4a", [].concat(zeros(6), u16(1), zeros(8), u16(2), u16(16), u16(0), u16(0), u32((sr << 16) >>> 0)), esds);
  var stsd = box("stsd", [].concat(u32(0), u32(1)), mp4a);
  var stts = box("stts", [].concat(u32(0), u32(1), u32(n), u32(1024)));
  /* opts.chunkFrames > 0: bagi sampel audio menjadi banyak chunk kecil (mis. ~2 detik) supaya
     pemutar (Safari/AVFoundation) tidak harus memperlakukan seluruh audio sebagai satu chunk
     puluhan MB. Isi byte audio tidak berubah; hanya tabel stsc/stco yang berbeda. */
  var cf = opts.chunkFrames | 0;
  var stsc, stco;
  if (cf > 0 && cf < n) {
    var nChunks = Math.ceil(n / cf), tail = n - (nChunks - 1) * cf;
    var stscBody = [].concat(u32(0), u32(tail === cf ? 1 : 2), u32(1), u32(cf), u32(1));
    if (tail !== cf) stscBody = stscBody.concat(u32(nChunks), u32(tail), u32(1));
    stsc = box("stsc", stscBody);
    var co = new Uint8Array(8 + nChunks * 4);
    co.set(u32(0), 0); co.set(u32(nChunks), 4);
    var pos = offset, fi = 0;
    for (var ci = 0; ci < nChunks; ci++) {
      co.set(u32(pos), 8 + ci * 4);
      var upto = Math.min(n, fi + cf);
      for (; fi < upto; fi++) pos += frames[fi].length;
    }
    stco = box("stco", co);
  } else {
    stsc = box("stsc", [].concat(u32(0), u32(1), u32(1), u32(n), u32(1)));
    stco = box("stco", [].concat(u32(0), u32(1), u32(offset)));
  }
  var sizes = new Uint8Array(12 + n * 4);
  sizes.set(u32(0), 0); sizes.set(u32(0), 4); sizes.set(u32(n), 8);
  for (i = 0; i < n; i++) sizes.set(u32(frames[i].length), 12 + i * 4);
  var stsz = box("stsz", sizes);
  var stbl = box("stbl", stsd, stts, stsc, stsz, stco);
  var minf = opts.qt
    ? box("minf", smhd, box("hdlr", [].concat(u32(0), str4("dhlr"), str4("alis"), u32(0), u32(0), u32(0), pascal("DataHandler"))), dinf, stbl)
    : box("minf", smhd, dinf, stbl);
  var mdia = box("mdia", mdhd, hdlr, minf);
  return { trak: box.apply(null, ["trak", tkhd].concat(edts, [mdia])), movDur: movDur };
}
function trakBox(frames, asc, sr, trackId, movieTs, offset, opts) {
  return trakBoxEx(frames, asc, sr, trackId, movieTs, offset, opts).trak;
}

function moovBox(frames, asc, sr, offset, opts) {
  var t = trakBoxEx(frames, asc, sr, 1, sr, offset, opts);
  var mvhd = box("mvhd", [].concat(u32(0), u32(0), u32(0), u32(sr), u32(t.movDur), u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(2)));
  return box("moov", mvhd, t.trak);
}

/* ---------- Normalisasi keluaran AudioEncoder ---------- */
/* Beberapa implementasi (Safari) bisa mengeluarkan ADTS, bukan AAC mentah, dan
   description yang bukan AudioSpecificConfig murni. Di sini keduanya dibereskan. */
function normalizeAac(frames, desc, sr, ch) {
  var out = [], asc = null, adts = 0, empty = 0, i;
  for (i = 0; i < frames.length; i++) {
    var f = frames[i];
    if (!f.length) { empty++; continue; }
    if (f.length > 7 && f[0] === 0xff && (f[1] & 0xf0) === 0xf0) {
      adts++;
      var hl = (f[1] & 1) ? 7 : 9;
      if (!asc) {
        var ot = ((f[2] >> 6) & 3) + 1, fi = (f[2] >> 2) & 15, c = ((f[2] & 1) << 2) | (f[3] >> 6);
        var v = (ot << 11) | (fi << 7) | (c << 3);
        asc = Uint8Array.of((v >> 8) & 255, v & 255);
      }
      out.push(f.subarray(hl));
    } else out.push(f);
  }
  var idx = SR_TABLE.indexOf(sr);
  if (!asc && desc && desc.length >= 2) {
    var ot2 = desc[0] >> 3, fi2 = ((desc[0] & 7) << 1) | (desc[1] >> 7);
    if ((ot2 === 2 || ot2 === 5 || ot2 === 29) && fi2 === idx && desc.length <= 8) asc = desc;
  }
  if (!asc) asc = makeAsc(sr, ch || 2);
  var hex = function (u, n) { var t = ""; for (var k = 0; k < Math.min(n, u.length); k++) t += (u[k] < 16 ? "0" : "") + u[k].toString(16); return t; };
  var diag = "frame=" + out.length + (adts ? " adts=" + adts : "") + (empty ? " kosong=" + empty : "")
    + " asc=" + hex(asc, 8) + " desc=" + (desc ? hex(desc, 8) + "/" + desc.length : "-") + " f0=" + (out.length ? hex(out[0], 6) : "-");
  return { frames: out, asc: asc, diag: diag };
}

/* Mengembalikan Blob audio/mp4. frames = array Uint8Array (satu per frame AAC). */
function muxM4A(frames, asc, sr, opts) {
  if (!frames.length) throw new Error("Tidak ada frame AAC yang dihasilkan.");
  var ftyp = box("ftyp", str4("M4A "), u32(0), str4("M4A "), str4("mp42"), str4("isom"));
  var moovLen = moovBox(frames, asc, sr, 0, opts).length;
  var offset = ftyp.length + moovLen + 8;
  var moov = moovBox(frames, asc, sr, offset, opts);
  var total = 0;
  for (var i = 0; i < frames.length; i++) {
    total += frames[i].length;
    if (!Number.isSafeInteger(total) || total > 0xffffffff - 8 || offset + total > 0xffffffff) {
      throw new Error("Data AAC melebihi batas offset/ukuran MP4 32-bit yang didukung.");
    }
  }
  var mdatHead = new Uint8Array(8);
  mdatHead.set(u32(total + 8), 0);
  mdatHead.set(str4("mdat"), 4);
  return new Blob([ftyp, moov, mdatHead].concat(frames), { type: "audio/mp4" });
}

/* ---------- Sink: tiap sink menerima Int16 stereo interleaved ---------- */
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function wavSink(sr) {
  var chunks = [], frames = 0;
  return {
    push: async function (i16) { chunks.push(i16.slice()); frames += i16.length >> 1; },
    finish: async function () {
      var b = new Blob([wavHeader(frames, sr)].concat(chunks), { type: "audio/wav" });
      chunks = [];
      return b;
    },
    abort: function () { chunks = []; }
  };
}

function mp3Sink(host, sr, kbps) {
  var w = host.mp3Worker();
  function call(msg, transfer) {
    return new Promise(function (resolve, reject) {
      function cleanup() { w.onmessage = null; w.onerror = null; }
      w.onmessage = function (e) {
        cleanup();
        if (e.data && e.data.op === "err") reject(new Error(e.data.message));
        else resolve(e.data);
      };
      w.onerror = function (e) {
        cleanup();
        reject(new Error((e && e.message) || "Worker MP3 gagal"));
      };
      w.postMessage(msg, transfer || []);
    });
  }
  var ready = call({ op: "init", sr: sr, kbps: kbps }).catch(function (e) {
    throw new Error("Encoder MP3 gagal dimuat. Butuh internet untuk memuat lamejs sekali. " + e.message);
  });
  /* Cegah unhandled promise rejection jika proses dibatalkan sebelum push() pertama. */
  ready.catch(function () {});
  return {
    push: async function (i16) {
      await ready;
      var c = i16.slice();
      await call({ op: "push", buf: c.buffer }, [c.buffer]);
    },
    finish: async function () {
      await ready;
      var r = await call({ op: "finish" });
      return r.blob;
    },
    abort: function () {
      try {
        w.onmessage = null;
        w.onerror = null;
        w.postMessage({ op: "abort" });
      } catch (e) {}
    }
  };
}

async function aacSupported(sr, kbps) {
  try {
    if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") return false;
    var r = await AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: sr || 44100, numberOfChannels: 2, bitrate: (kbps || 128) * 1000 });
    return !!(r && r.supported);
  } catch (e) { return false; }
}

async function aacSupportedBitrates(sr, candidates) {
  var list = Array.isArray(candidates) && candidates.length ? candidates : [96, 128, 160, 192, 256, 320];
  var sorted = list.map(Number).filter(function (n) { return isFinite(n) && n > 0; }).sort(function (a, b) { return a - b; });
  var out = [];
  for (var i = 0; i < sorted.length; i++) {
    if (await aacSupported(sr || SR_IN, sorted[i])) out.push(sorted[i]);
  }
  return out;
}

function aacSink(sr, kbps) {
  var frames = [], desc = null, err = null, done = 0;
  var enc = new AudioEncoder({
    output: function (chunk, meta) {
      var b = new Uint8Array(chunk.byteLength);
      chunk.copyTo(b);
      frames.push(b);
      var d = meta && meta.decoderConfig && meta.decoderConfig.description;
      if (d && !desc) {
        var u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
        desc = new Uint8Array(u);
      }
    },
    error: function (e) { err = e; }
  });
  enc.configure({ codec: "mp4a.40.2", sampleRate: sr, numberOfChannels: 2, bitrate: kbps * 1000 });
  async function raw() {
    var flushErr = null;
    try {
      if (enc.state !== "closed") await enc.flush();
    } catch (e) { flushErr = e; }
    try {
      if (enc.state !== "closed") enc.close();
    } catch (e) {}
    if (err) throw new Error("Encoder AAC gagal: " + (err.message || err));
    if (flushErr) throw new Error("Encoder AAC gagal: " + (flushErr.message || flushErr));
    return normalizeAac(frames, desc, sr, 2);
  }
  return {
    push: async function (i16) {
      if (err) throw new Error("Encoder AAC gagal: " + (err.message || err));
      var n = i16.length >> 1;
      if (n <= 0) return;
      var ad = new AudioData({
        format: "s16", sampleRate: sr, numberOfFrames: n, numberOfChannels: 2,
        timestamp: Math.round(done / sr * 1e6), data: i16.slice()
      });
      done += n;
      try {
        enc.encode(ad);
      } finally {
        try { ad.close(); } catch (e) {}
      }
      while (enc.encodeQueueSize > 8 && !err) await sleep(5);
    },
    raw: raw,
    finish: async function () {
      var r = await raw();
      var availableLead = Math.max(0, r.frames.length * 1024 - done);
      var priming = Math.min(AAC_PRIMING, availableLead);
      return muxM4A(r.frames, r.asc, sr, { priming: priming });
    },
    abort: function () {
      frames.length = 0;
      try { enc.close(); } catch (e) {}
    }
  };
}

/* ---------- Perkiraan ukuran ---------- */
function bytesPerSec(fmt, sr, kbps) {
  if (fmt === "wav") return sr * 4;
  return kbps * 125;
}

/* Mengalirkan PCM dari pecahan s0..s1 (frame) ke sink, per potongan kecil. */
async function readTrackRange(pieces, starts, from, to) {
  var out = new Int16Array(Math.max(0, to - from) * 2);
  for (var i = 0; i < pieces.length; i++) {
    var a = Math.max(from, starts[i]), b = Math.min(to, starts[i] + pieces[i].samples);
    if (b <= a) continue;
    var blob = await pieces[i].getBlob();
    var ab = await blob.slice(HEAD + (a - starts[i]) * 4, HEAD + (b - starts[i]) * 4).arrayBuffer();
    var evenBytes = ab.byteLength & ~1;
    if (evenBytes > 0) out.set(new Int16Array(ab, 0, evenBytes >> 1), (a - from) * 2);
  }
  return out;
}

/* Streams only the saved vocal output. Processing is bounded to short PCM chunks.
   Optional gain, trim, and fades are applied before encoding. */
async function feedPieces(opts, pieces, starts, s0, s1, sink, rs, onFrac) {
  var STEP = 65536;
  var trimStart = Math.max(0, opts.trimStartSamples | 0);
  var gainV = Math.max(0, Math.min(1.5, Number(opts.vocalGain == null ? 1 : opts.vocalGain)));
  var originalGain = Math.max(0, Math.min(1, Number(opts.originalGain || 0)));
  var fadeIn = Math.max(0, opts.fadeInSamples | 0);
  var fadeOut = Math.max(0, opts.fadeOutSamples | 0);
  var totalOut = opts.outputSamples || (s1 - s0);
  for (var f = s0; f < s1; f += STEP) {
    if (opts.shouldStop && opts.shouldStop()) return { stopped: true };
    var g = Math.min(s1, f + STEP);
    var sourceFrom = trimStart + f, sourceTo = trimStart + g;
    var vData = await readTrackRange(pieces, starts, sourceFrom, sourceTo);
    var original = originalGain > 0 && typeof opts.originalRead === "function"
      ? await opts.originalRead(sourceFrom, g - f) : null;
    var out = new Int16Array((g - f) * 2);
    for (var j = 0; j < g - f; j++) {
      var envelope = 1;
      if (fadeIn > 0 && f + j < fadeIn) envelope = Math.min(envelope, (f + j) / fadeIn);
      if (fadeOut > 0 && totalOut - (f + j) <= fadeOut) envelope = Math.min(envelope, Math.max(0, (totalOut - (f + j)) / fadeOut));
      for (var ch = 0; ch < 2; ch++) {
        var ix = j * 2 + ch;
        var sample = vData[ix] * gainV;
        if (original) {
          var originalChannel = ch === 0 ? original.l : original.r;
          var originalSample = originalChannel && j < originalChannel.length ? originalChannel[j] : 0;
          sample += originalSample * (originalSample < 0 ? 32768 : 32767) * originalGain;
        }
        sample *= envelope;
        out[ix] = Math.max(-32768, Math.min(32767, Math.round(sample)));
      }
    }
    var pcm = rs ? rs(out) : out;
    await sink.push(pcm);
    if (onFrac) onFrac((g - s0) / (s1 - s0));
  }
  if (rs && rs.flush) {
    var tail = rs.flush();
    if (tail.length) await sink.push(tail);
  }
  return { stopped: false };
}

/* Encode the completed vocal pieces as raw AAC frames for MP4/MOV remuxing.
   This keeps the v10 vocal-only PCM path and does not create an instrumental stem. */
async function encodeAac(opts) {
  var pieces = opts.pieces || [], total = 0, starts = [], i;
  for (i = 0; i < pieces.length; i++) { starts.push(total); total += pieces[i].samples; }
  if (!total) throw new Error("Belum ada hasil vokal untuk dimasukkan ke video.");
  var trimStart = Math.max(0, Math.min(total - 1, Math.round(opts.trimStartSamples || 0)));
  var trimEnd = Math.max(0, Math.min(total - trimStart - 1, Math.round(opts.trimEndSamples || 0)));
  var outputSamples = total - trimStart - trimEnd;
  var feedOpts = Object.assign({}, opts, {
    trimStartSamples: trimStart,
    outputSamples: outputSamples,
    fadeInSamples: Math.max(0, Math.round(opts.fadeInSamples || 0)),
    fadeOutSamples: Math.max(0, Math.round(opts.fadeOutSamples || 0))
  });
  var sink = aacSink(SR_IN, opts.kbps || 160);
  try {
    var fed = await feedPieces(feedOpts, pieces, starts, 0, outputSamples, sink, null, opts.onProgress);
    if (fed.stopped) { sink.abort(); return { stopped: true }; }
    var r = await sink.raw();
    var encodedSamples = r.frames.length * 1024;
    var extraSamples = Math.max(0, encodedSamples - outputSamples);
    var priming = Math.min(AAC_PRIMING, extraSamples);
    var tailPadding = extraSamples - priming;
    var diag = r.diag + " inputSamples=" + outputSamples + " encodedSamples=" + encodedSamples
      + " primingRequested=" + AAC_PRIMING + " primingApplied=" + priming + " tailPadding=" + tailPadding;
    return { stopped: false, frames: r.frames, asc: r.asc, sr: SR_IN, diag: diag, priming: priming,
      tailPadding: tailPadding, primingAdjusted: priming !== AAC_PRIMING };
  } catch (e) { sink.abort(); throw e; }
}

/* Render a short in-browser preview using the same track/gain/trim/fade path as export. */
async function preview(opts) {
  var pieces = opts.pieces || [], total = 0, starts = [], i;
  for (i = 0; i < pieces.length; i++) { starts.push(total); total += pieces[i].samples; }
  if (!total) throw new Error("Belum ada pecahan untuk dipreview.");
  var trimStart = Math.max(0, Math.min(total - 1, Math.round(opts.trimStartSamples || 0)));
  var trimEnd = Math.max(0, Math.min(total - trimStart - 1, Math.round(opts.trimEndSamples || 0)));
  var outputSamples = total - trimStart - trimEnd;
  var previewSamples = Math.min(outputSamples, Math.max(1, Math.round((opts.previewSeconds || 30) * SR_IN)));
  var feedOpts = Object.assign({}, opts, { trimStartSamples: trimStart, outputSamples: outputSamples,
    fadeInSamples: Math.max(0, Math.round(opts.fadeInSamples || 0)),
    fadeOutSamples: Math.max(0, Math.round(opts.fadeOutSamples || 0)) });
  var sink = wavSink(SR_IN);
  try {
    var fed = await feedPieces(feedOpts, pieces, starts, 0, previewSamples, sink, null, opts.onProgress);
    if (fed.stopped) { sink.abort(); return { stopped: true }; }
    return { stopped: false, blob: await sink.finish(), samples: previewSamples, duration: previewSamples / SR_IN };
  } catch (e) { sink.abort(); throw e; }
}

/* opts: pieces [{samples,getBlob}], trimStartSamples, trimEndSamples,
   vocalGain, fadeInSamples, fadeOutSamples, fmt, etc. */
async function run(opts) {
  var pieces = opts.pieces, i;
  var total = 0;
  for (i = 0; i < pieces.length; i++) total += pieces[i].samples;
  if (!total) throw new Error("Belum ada pecahan untuk diekspor.");
  var trimStart = Math.max(0, Math.min(total - 1, Math.round(opts.trimStartSamples || 0)));
  var trimEnd = Math.max(0, Math.min(total - trimStart - 1, Math.round(opts.trimEndSamples || 0)));
  var outputTotal = total - trimStart - trimEnd;
  var segFrames = opts.segSec > 0 ? Math.round(opts.segSec * SR_IN) : outputTotal;
  var nSeg = Math.ceil(outputTotal / segFrames);
  var ext = opts.fmt === "wav" ? "wav" : (opts.fmt === "mp3" ? "mp3" : "m4a");
  var outSr = opts.fmt === "wav" ? opts.sr : SR_IN;
  var starts = [], acc = 0;
  for (i = 0; i < pieces.length; i++) { starts.push(acc); acc += pieces[i].samples; }
  var feedOpts = Object.assign({}, opts, { trimStartSamples: trimStart, outputSamples: outputTotal,
    fadeInSamples: Math.max(0, Math.round(opts.fadeInSamples || 0)),
    fadeOutSamples: Math.max(0, Math.round(opts.fadeOutSamples || 0)) });
  var simpleVocal = trimStart === 0 && trimEnd === 0
    && (opts.vocalGain == null || Number(opts.vocalGain) === 1)
    && !(Number(opts.originalGain) > 0)
    && !(opts.fadeInSamples || opts.fadeOutSamples);

  for (var k = 0; k < nSeg; k++) {
    if (opts.shouldStop && opts.shouldStop()) return { stopped: true, done: k, n: nSeg };
    var s0 = k * segFrames, s1 = Math.min(outputTotal, s0 + segFrames);
    var name = opts.nameFor(k, nSeg, ext);
    var blob;
    if (opts.fmt === "wav" && outSr === SR_IN && simpleVocal) {
      var src0 = trimStart + s0, src1 = trimStart + s1;
      var parts = [wavHeader(s1 - s0, SR_IN)];
      for (i = 0; i < pieces.length; i++) {
        var a = Math.max(src0, starts[i]), b = Math.min(src1, starts[i] + pieces[i].samples);
        if (b <= a) continue;
        var pb = await pieces[i].getBlob();
        parts.push(pb.slice(HEAD + (a - starts[i]) * 4, HEAD + (b - starts[i]) * 4));
      }
      blob = new Blob(parts, { type: "audio/wav" });
      if (opts.onProgress) opts.onProgress(k, nSeg, 1, "");
    } else {
      var sink = opts.fmt === "wav" ? wavSink(outSr)
        : opts.fmt === "mp3" ? mp3Sink(opts, SR_IN, opts.kbps)
        : aacSink(SR_IN, opts.kbps);
      var rs = outSr !== SR_IN ? makeResampler(SR_IN, outSr) : null;
      try {
        var fed = await feedPieces(feedOpts, pieces, starts, s0, s1, sink, rs, function (fr) {
          if (opts.onProgress) opts.onProgress(k, nSeg, fr, "");
        });
        if (fed.stopped) { sink.abort(); return { stopped: true, done: k, n: nSeg }; }
        blob = await sink.finish();
      } catch (e) { sink.abort(); throw e; }
    }
    opts.onFile(blob, name);
    blob = null;
    if (k < nSeg - 1) await sleep(900);
  }
  return { stopped: false, done: nSeg, n: nSeg };
}

var api = {
  wavHeader: wavHeader, makeResampler: makeResampler, resampleFloat: resampleFloat, muxM4A: muxM4A, makeAsc: makeAsc,
  aacSupported: aacSupported, aacSupportedBitrates: aacSupportedBitrates, bytesPerSec: bytesPerSec, run: run, preview: preview, encodeAac: encodeAac,
  trakBox: trakBox, trakBoxEx: trakBoxEx, AAC_PRIMING: AAC_PRIMING, normalizeAac: normalizeAac, box: box, u32: u32, str4: str4, SR_IN: SR_IN
};
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.Exporter = api;
})(typeof self !== "undefined" ? self : this);

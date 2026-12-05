/* Preview-only VP9 MP4 → WebM remux. Video samples are copied, not re-encoded.
   A separate audio element carries the original AAC/MP3 track in the UI.
   WebM/VP9 support is available in Safari on iOS/iPadOS 17.4+; the runtime
   must still confirm actual decoding because device/codec profiles vary. */
(function (root) {
  "use strict";

  function tp(u, o) { return String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]); }
  function rd32(u, o) { return ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0; }

  function vint(value) {
    var n = value < 0 ? 0 : value;
    var length = 1;
    while (length < 8 && n >= Math.pow(2, 7 * length) - 1) length++;
    var buf = new Uint8Array(length);
    var marker = 1 << (8 - length);
    var shifted = n;
    for (var i = length - 1; i >= 1; i--) {
      buf[i] = shifted & 255;
      shifted = Math.floor(shifted / 256);
    }
    buf[0] = marker | (shifted & (marker - 1));
    return buf;
  }

  function idBytes(idNum) {
    var tmp = [];
    var n = idNum;
    if (!n) return new Uint8Array([0]);
    while (n > 0) { tmp.push(n & 255); n = Math.floor(n / 256); }
    tmp.reverse();
    return new Uint8Array(tmp);
  }

  function cat(parts) {
    var n = 0, i;
    for (i = 0; i < parts.length; i++) n += parts[i].length;
    var out = new Uint8Array(n), p = 0;
    for (i = 0; i < parts.length; i++) { out.set(parts[i], p); p += parts[i].length; }
    return out;
  }

  function el(idNum, data) {
    var body = data instanceof Uint8Array ? data : cat(data);
    return cat([idBytes(idNum), vint(body.length), body]);
  }

  function u8(n) { return new Uint8Array([n & 255]); }
  function u16(n) { return new Uint8Array([(n >> 8) & 255, n & 255]); }
  function u32(n) { return new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]); }
  function uintMin(n) {
    n = n < 0 ? 0 : Math.floor(n);
    if (n <= 0xff) return u8(n);
    if (n <= 0xffff) return u16(n);
    if (n <= 0xffffff) return new Uint8Array([(n >> 16) & 255, (n >> 8) & 255, n & 255]);
    return u32(n >>> 0);
  }
  function f64(n) {
    var b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, n, false);
    return b;
  }
  function str(s) {
    var a = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 255;
    return a;
  }

  async function topLevel(file) {
    var out = [], pos = 0;
    while (pos + 8 <= file.size) {
      var u = new Uint8Array(await file.slice(pos, pos + 16).arrayBuffer());
      var z = rd32(u, 0), h = 8;
      if (z === 1) {
        if (u.byteLength < 16) break;
        z = rd32(u, 8) * 4294967296 + rd32(u, 12);
        h = 16;
      } else if (z === 0) z = file.size - pos;
      if (!isFinite(z) || z < h || pos + z > file.size + 0.5) break;
      out.push({ type: tp(u, 4), start: pos, hdr: h, end: pos + z });
      pos += z;
    }
    return out;
  }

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
    if (!box) return null;
    var kids = list(u, box.start + box.hdr, box.end);
    for (var i = 0; i < kids.length; i++) if (kids[i].type === type) return kids[i];
    return null;
  }

  function payload(box) { return box.start + box.hdr; }

  function trackSize(u, trak) {
    var tkhd = child(u, trak, "tkhd");
    if (!tkhd) return { width: 0, height: 0 };
    var p = payload(tkhd);
    var ver = u[p];
    var o = p + (ver === 1 ? 88 : 76);
    if (o + 8 > tkhd.end) return { width: 0, height: 0 };
    return { width: rd32(u, o) / 65536, height: rd32(u, o + 4) / 65536 };
  }

  async function readVideoSamples(file) {
    var top = await topLevel(file);
    var moovB = null;
    for (var i = 0; i < top.length; i++) if (top[i].type === "moov") { moovB = top[i]; break; }
    if (!moovB) throw new Error("Bukan MP4 (moov tidak ada).");
    if (moovB.end - moovB.start > 32 * 1024 * 1024) throw new Error("Header video terlalu besar untuk preview.");
    var u = new Uint8Array(await file.slice(moovB.start, moovB.end).arrayBuffer());
    var root = { start: 0, hdr: moovB.hdr, end: u.length };
    var kids = list(u, root.start + root.hdr, root.end);
    var trak = null, mdia = null;
    for (i = 0; i < kids.length; i++) {
      if (kids[i].type !== "trak") continue;
      var m = child(u, kids[i], "mdia");
      var hd = child(u, m, "hdlr");
      if (hd && tp(u, payload(hd) + 8) === "vide") { trak = kids[i]; mdia = m; break; }
    }
    if (!trak) throw new Error("Trek video tidak ditemukan.");
    var mdhd = child(u, mdia, "mdhd");
    if (!mdhd || payload(mdhd) + 24 > mdhd.end) throw new Error("Header waktu video (mdhd) tidak lengkap.");
    var ver = u[payload(mdhd)];
    var timescale = rd32(u, payload(mdhd) + (ver === 1 ? 20 : 12));
    if (!timescale) throw new Error("Skala waktu video nol.");
    var minf = child(u, mdia, "minf");
    var stbl = minf && child(u, minf, "stbl");
    var stsd = stbl && child(u, stbl, "stsd");
    if (!stbl || !stsd || payload(stsd) + 16 > stsd.end) throw new Error("Tabel deskripsi video (stsd) tidak lengkap.");
    var entry = payload(stsd) + 8;
    var codec = tp(u, entry + 4);
    if (codec !== "vp09") throw new Error("Preview WebM hanya untuk VP9, bukan " + codec.trim() + ".");
    var width = 0, height = 0;
    if (entry + 36 <= stsd.end) {
      width = (u[entry + 32] << 8) | u[entry + 33];
      height = (u[entry + 34] << 8) | u[entry + 35];
    }
    var dim = trackSize(u, trak);
    if (dim.width > 1 && dim.height > 1) { width = Math.round(dim.width); height = Math.round(dim.height); }
    if (!width || !height) throw new Error("Ukuran gambar VP9 tidak terbaca.");

    var ctts = child(u, stbl, "ctts");
    if (ctts) {
      var compCount = rd32(u, payload(ctts) + 4);
      if (payload(ctts) + 8 + compCount * 8 > ctts.end) throw new Error("Tabel waktu komposisi VP9 tidak lengkap.");
      for (var ci = 0; ci < compCount; ci++) {
        if (rd32(u, payload(ctts) + 12 + ci * 8) !== 0) throw new Error("VP9 dengan composition-time offset belum didukung untuk preview tanpa konversi. File asli tetap aman.");
      }
    }
    var stts = child(u, stbl, "stts");
    if (!stts || payload(stts) + 8 > stts.end) throw new Error("Tabel durasi frame (stts) tidak ditemukan.");
    var nDur = rd32(u, payload(stts) + 4);
    if (payload(stts) + 8 + nDur * 8 > stts.end) throw new Error("Tabel durasi frame (stts) terpotong.");
    var counts = [], deltas = [];
    for (i = 0; i < nDur; i++) {
      counts.push(rd32(u, payload(stts) + 8 + i * 8));
      deltas.push(rd32(u, payload(stts) + 12 + i * 8));
    }
    var stsz = child(u, stbl, "stsz");
    if (!stsz || payload(stsz) + 12 > stsz.end) throw new Error("Tabel ukuran frame (stsz) tidak ditemukan.");
    var uniform = rd32(u, payload(stsz) + 4);
    var nF = rd32(u, payload(stsz) + 8);
    if (!nF || nF > 2000000) throw new Error("Jumlah frame VP9 tidak masuk akal.");
    if (!uniform && payload(stsz) + 12 + nF * 4 > stsz.end) throw new Error("Tabel ukuran frame (stsz) terpotong.");
    var sizes = new Uint32Array(nF);
    for (i = 0; i < nF; i++) sizes[i] = uniform || rd32(u, payload(stsz) + 12 + i * 4);
    var durations = new Float64Array(nF);
    var di = 0, left = 0, delta = deltas[0] || Math.round(timescale / 30);
    for (i = 0; i < nF; i++) {
      if (left <= 0 && di < counts.length) { left = counts[di]; delta = deltas[di] || delta; di++; }
      durations[i] = delta / timescale;
      left--;
    }
    var stsc = child(u, stbl, "stsc");
    if (!stsc || payload(stsc) + 8 > stsc.end) throw new Error("Tabel chunk sampel (stsc) tidak ditemukan.");
    var nSc = rd32(u, payload(stsc) + 4);
    if (payload(stsc) + 8 + nSc * 12 > stsc.end) throw new Error("Tabel chunk sampel (stsc) terpotong.");
    var first = [], per = [];
    for (i = 0; i < nSc; i++) {
      first.push(rd32(u, payload(stsc) + 8 + i * 12));
      per.push(rd32(u, payload(stsc) + 12 + i * 12));
    }
    var stco = child(u, stbl, "stco");
    var c64 = false;
    if (!stco) { stco = child(u, stbl, "co64"); c64 = true; }
    if (!stco || payload(stco) + 8 > stco.end) throw new Error("Offset sampel video tidak ketemu.");
    var nC = rd32(u, payload(stco) + 4);
    if (payload(stco) + 8 + nC * (c64 ? 8 : 4) > stco.end) throw new Error("Tabel offset sampel video terpotong.");
    var offsets = new Float64Array(nF);
    var si = 0, ei = 0;
    for (var chunk = 0; chunk < nC && si < nF; chunk++) {
      while (ei + 1 < nSc && first[ei + 1] <= chunk + 1) ei++;
      var o = c64 ? rd32(u, payload(stco) + 8 + chunk * 8) * 4294967296 + rd32(u, payload(stco) + 12 + chunk * 8) : rd32(u, payload(stco) + 8 + chunk * 4);
      var count = per[ei] || 1;
      for (var k = 0; k < count && si < nF; k++) { offsets[si] = o; o += sizes[si]; si++; }
    }
    if (si < nF) throw new Error("Tabel sampel VP9 tidak lengkap.");
    var keys = new Uint8Array(nF);
    var stss = child(u, stbl, "stss");
    if (!stss) keys.fill(1); // ISO BMFF: no stss means every sample is sync.
    else {
      var nK = rd32(u, payload(stss) + 4);
      if (payload(stss) + 8 + nK * 4 > stss.end) throw new Error("Tabel keyframe VP9 tidak lengkap.");
      for (i = 0; i < nK; i++) {
        var num = rd32(u, payload(stss) + 8 + i * 4);
        if (num >= 1 && num <= nF) keys[num - 1] = 1;
      }
      if (!keys[0]) throw new Error("Frame pertama VP9 bukan keyframe. Preview tidak dapat dimulai dengan aman.");
    }
    var total = 0;
    for (i = 0; i < nF; i++) {
      if (offsets[i] + sizes[i] > file.size) throw new Error("Data frame VP9 terpotong melewati akhir berkas.");
      total += sizes[i];
    }
    if (total > 160 * 1024 * 1024) throw new Error("Video VP9 terlalu besar untuk preview di memori.");
    var frames = new Array(nF);
    i = 0;
    while (i < nF) {
      var j = i, end = offsets[i] + sizes[i];
      while (j + 1 < nF && offsets[j + 1] === end) { j++; end += sizes[j]; }
      var raw = new Uint8Array(await file.slice(offsets[i], end).arrayBuffer());
      var r = 0;
      for (var s = i; s <= j; s++) {
        frames[s] = raw.subarray(r, r + sizes[s]);
        r += sizes[s];
      }
      i = j + 1;
    }
    var duration = 0;
    for (i = 0; i < nF; i++) duration += durations[i];
    return { frames: frames, durations: durations, keys: keys, width: width, height: height, duration: duration };
  }

  function buildWebm(samples) {
    var durationMs = Math.max(1, Math.round(samples.duration * 1000));
    var info = el(0x1549A966, [
      el(0x2AD7B1, u32(1000000)),
      el(0x4489, f64(durationMs)),
      el(0x4D80, str("VideoPlayer")),
      el(0x5741, str("VideoPlayer 10.23.7"))
    ]);
    var tracks = el(0x1654AE6B, el(0xAE, [
      el(0xD7, u8(1)),
      el(0x73C5, u32(1)),
      el(0x83, u8(1)),
      el(0x86, str("V_VP9")),
      el(0x23E383, u32(Math.max(1, Math.round((samples.duration / samples.frames.length) * 1e9)) >>> 0)),
      el(0xE0, [el(0xB0, uintMin(samples.width)), el(0xBA, uintMin(samples.height))])
    ]));
    var prefix = info.length + tracks.length;
    var clusters = [];
    var cues = [];
    var cursor = prefix;
    var t = 0;
    var clusterStart = 0;
    var clusterStartsWithKey = false;
    var blocks = [];
    function flush(atMs, isKeyCluster) {
      if (!blocks.length) return;
      var cluster = el(0x1F43B675, [el(0xE7, uintMin(atMs))].concat(blocks));
      if (isKeyCluster) cues.push({ time: atMs, pos: cursor });
      clusters.push(cluster);
      cursor += cluster.length;
      blocks = [];
    }
    for (var i = 0; i < samples.frames.length; i++) {
      var rel = Math.round(t * 1000) - clusterStart;
      if (!blocks.length) {
        clusterStart = Math.round(t * 1000);
        clusterStartsWithKey = !!samples.keys[i];
      }
      if (blocks.length && (rel > 15000 || (samples.keys[i] && rel > 4000))) {
        flush(clusterStart, clusterStartsWithKey);
        clusterStart = Math.round(t * 1000);
        clusterStartsWithKey = !!samples.keys[i];
        rel = 0;
      }
      var frame = samples.frames[i];
      var payload = new Uint8Array(4 + frame.length);
      payload[0] = 0x81;
      payload[1] = (rel >> 8) & 255;
      payload[2] = rel & 255;
      payload[3] = samples.keys[i] ? 0x80 : 0;
      payload.set(frame, 4);
      blocks.push(el(0xA3, payload));
      // The block now owns a copy; release the source sample view progressively
      // so large previews do not retain a second full set of VP9 sample buffers.
      samples.frames[i] = null;
      t += samples.durations[i];
    }
    flush(clusterStart, clusterStartsWithKey);
    var cuePoints = cues.map(function (cue) {
      return el(0xBB, [
        el(0xB3, uintMin(cue.time)),
        el(0xB7, [el(0xF7, u8(1)), el(0xF1, uintMin(cue.pos))])
      ]);
    });
    var cueIndex = el(0x1C53BB6B, cuePoints);
    var segmentBodySize = info.length + tracks.length + cueIndex.length;
    for (var c = 0; c < clusters.length; c++) segmentBodySize += clusters[c].length;
    var segmentHeader = cat([idBytes(0x18538067), vint(segmentBodySize)]);
    var header = el(0x1A45DFA3, [
      el(0x4286, u8(1)),
      el(0x42F7, u8(1)),
      el(0x42F2, u8(4)),
      el(0x42F3, u8(8)),
      el(0x4282, str("webm")),
      el(0x4287, u8(2)),
      el(0x4285, u8(2))
    ]);
    // Keep clusters as Blob parts instead of concatenating the entire remuxed
    // movie into another monolithic Uint8Array. This reduces peak mobile RAM.
    return new Blob([header, segmentHeader, info, tracks].concat(clusters, [cueIndex]), { type: "video/webm" });
  }

  async function build(file) {
    if (!file || !file.size) throw new Error("Berkas video kosong.");
    if (file.size > 180 * 1024 * 1024) throw new Error("Berkas terlalu besar untuk preview VP9 di browser.");
    var samples = await readVideoSamples(file);
    var blob = buildWebm(samples);
    return { blob: blob, width: samples.width, height: samples.height, duration: samples.duration, frames: samples.frames.length };
  }

  var api = { build: build, readVideoSamples: readVideoSamples };
  root.Vp9Webm = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

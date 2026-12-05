/* Worker encoder MP3. lamejs dimuat hanya saat MP3 dipilih: lib/lame.min.js (lokal, bisa offline) dulu, jsDelivr sebagai cadangan. */
"use strict";
var LAME_LOCAL = new URL("lib/lame.min.js", self.location.href).href;
var LAME = "https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js";
var loaded = false, enc = null, out = [];
onmessage = function (e) {
  var m = e.data;
  try {
    if (m.op === "init") {
      if (!loaded) { try { importScripts(LAME_LOCAL); } catch (err) { importScripts(LAME); } loaded = true; }
      if (typeof lamejs === "undefined" || !lamejs.Mp3Encoder) throw new Error("lamejs tidak ditemukan setelah dimuat");
      enc = new lamejs.Mp3Encoder(2, m.sr, m.kbps);
      out = [];
      postMessage({ op: "ok" });
    } else if (m.op === "push") {
      var a = new Int16Array(m.buf);
      var n = a.length >> 1;
      var l = new Int16Array(n), r = new Int16Array(n);
      for (var i = 0; i < n; i++) { l[i] = a[i * 2]; r[i] = a[i * 2 + 1]; }
      for (var j = 0; j < n; j += 1152) {
        var e2 = Math.min(n, j + 1152);
        var o = enc.encodeBuffer(l.subarray(j, e2), r.subarray(j, e2));
        if (o.length) out.push(new Uint8Array(o));
      }
      postMessage({ op: "ok" });
    } else if (m.op === "finish") {
      if (!enc) throw new Error("Encoder MP3 belum diinisialisasi");
      var f = enc.flush();
      if (f.length) out.push(new Uint8Array(f));
      var blob = new Blob(out, { type: "audio/mpeg" });
      out = []; enc = null;
      postMessage({ op: "done", blob: blob });
    } else if (m.op === "abort") {
      out = []; enc = null;
      postMessage({ op: "ok" });
    }
  } catch (err) {
    out = []; enc = null;
    postMessage({ op: "err", message: String((err && err.message) || err) });
  }
};

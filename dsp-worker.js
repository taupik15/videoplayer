/* dsp-worker.js (pipeline DSP-GPU Spleeter & UVR, 10.21.4)
   Worker khusus kerja CPU Spleeter (stft, istft) dan UVR/MDX-Net (mdxStft, mdxIstft), tanpa ONNX Runtime.
   Tanpa keadaan audio (stateless): aman dipakai ulang antar-PIECE dan antar-berkas dalam satu sesi model.
   Buffer besar dipindah (transfer), bukan disalin. Setiap balasan membawa id pesan. */
var _wq = ""; try { _wq = new URL(self.location.href).search || ""; } catch (e) {}
var _qv = _wq || "?v=1321";
importScripts("dsp.js" + _qv, "spleeter-stages.js" + _qv);
/* Diagnostik saja: jam epoch Worker (timeOrigin + now) untuk memisahkan biaya pesan dari biaya hitung. */
function epochNow() {
  try { if (self.performance && performance.timeOrigin) return performance.timeOrigin + performance.now(); } catch (e) {}
  return null;
}
var BOOT_EPOCH = epochNow();
var mdxPackCache = {};
function getMdxPack(cfg) {
  var key = cfg.N + "|" + cfg.H + "|" + cfg.T;
  var p = mdxPackCache[key];
  if (!p) p = mdxPackCache[key] = Dsp.mdxEnvelope(cfg.N, cfg.H, cfg.T);
  return p;
}
function packStereoI16(l, r, from, reqLen) {
  var avail = Math.min(l.length - from, r.length - from);
  var n = Math.max(0, Math.min(reqLen, avail));
  var i16 = new Int16Array(reqLen * 2);
  var peak = 0, clipped = 0;
  for (var i = 0; i < n; i++) {
    var a = l[from + i], b = r[from + i];
    var pa = a < 0 ? -a : a, pb = b < 0 ? -b : b;
    if (pa > peak) peak = pa;
    if (pb > peak) peak = pb;
    if (pa > 1) clipped++;
    if (pb > 1) clipped++;
    if (a > 1) a = 1; else if (a < -1) a = -1;
    if (b > 1) b = 1; else if (b < -1) b = -1;
    var o = i * 2;
    i16[o] = a < 0 ? a * 0x8000 : a * 0x7fff;
    i16[o + 1] = b < 0 ? b * 0x8000 : b * 0x7fff;
  }
  return { i16: i16, wrote: n, peak: peak, clipped: clipped, samples: n };
}
self.onmessage = function (ev) {
  var m = ev.data;
  if (!m) return;
  var wIn = epochNow();
  try {
    if (m.op === "ping") {
      self.postMessage({ op: "ping", id: m.id, wBoot: BOOT_EPOCH, wIn: wIn, wOut: epochNow() });
    } else if (m.op === "stft") {
      var L = m.l instanceof Float32Array ? m.l : new Float32Array(m.l);
      var R = m.r instanceof Float32Array ? m.r : new Float32Array(m.r);
      var a = SpStages.analyze(L, R);
      var out = {
        op: "stft", id: m.id, frames: a.frames, splits: a.splits, bins: a.left.bins, stftMs: a.stftMs,
        mag: a.mag, lRe: a.left.real, lIm: a.left.imag, rRe: a.right.real, rIm: a.right.imag, n: L.length,
        wIn: wIn, wOut: epochNow()
      };
      self.postMessage(out, [a.mag.buffer, a.left.real.buffer, a.left.imag.buffer, a.right.real.buffer, a.right.imag.buffer]);
    } else if (m.op === "istft") {
      var left = { real: m.lRe, imag: m.lIm, frames: m.frames, bins: m.bins };
      var right = { real: m.rRe, imag: m.rIm, frames: m.frames, bins: m.bins };
      var y = SpStages.synthesize(left, right, m.frames, m.splits, m.mask || m.v, m.mask ? null : m.g, m.n);
      if (m.packI16 && m.sliceStart != null && m.sliceLen != null) {
        var pk = packStereoI16(y.l, y.r, m.sliceStart | 0, m.sliceLen | 0);
        self.postMessage({ op: "istft", id: m.id, i16: pk.i16, wrote: pk.wrote, peak: pk.peak, clipped: pk.clipped, samples: pk.samples, istftMs: y.istftMs, outSamples: y.outSamples, wIn: wIn, wOut: epochNow() }, [pk.i16.buffer]);
      } else {
        self.postMessage({ op: "istft", id: m.id, l: y.l, r: y.r, istftMs: y.istftMs, outSamples: y.outSamples, wIn: wIn, wOut: epochNow() }, [y.l.buffer, y.r.buffer]);
      }
    } else if (m.op === "mdxStft") {
      var cfg = m.cfg;
      var pack = getMdxPack(cfg);
      var xL = m.l instanceof Float32Array ? m.l : new Float32Array(m.l);
      var xR = m.r instanceof Float32Array ? m.r : new Float32Array(m.r);
      var inp = new Float32Array(4 * cfg.F * cfg.T);
      var t0 = performance.now();
      if (Dsp.mdxStftStereo) {
        Dsp.mdxStftStereo(xL, xR, cfg, pack.win, inp);
      } else {
        Dsp.mdxStft(xL, cfg, pack.win, inp, 0);
        Dsp.mdxStft(xR, cfg, pack.win, inp, 1);
      }
      var stftMs = performance.now() - t0;
      self.postMessage({ op: "mdxStft", id: m.id, inp: inp, stftMs: stftMs, wIn: wIn, wOut: epochNow() }, [inp.buffer]);
    } else if (m.op === "mdxIstft") {
      var cfg2 = m.cfg;
      var pack2 = getMdxPack(cfg2);
      var spec = m.spec instanceof Float32Array ? m.spec : new Float32Array(m.spec);
      var t1 = performance.now();
      var segL, segR;
      if (Dsp.mdxIstftStereo) {
        var ms = Dsp.mdxIstftStereo(spec, cfg2, pack2.win, pack2.env);
        segL = ms.l; segR = ms.r;
      } else {
        segL = Dsp.mdxIstft(spec, 0, cfg2, pack2.win, pack2.env);
        segR = Dsp.mdxIstft(spec, 1, cfg2, pack2.win, pack2.env);
      }
      var istftMs = performance.now() - t1;
      if (m.packI16 && !m.keepFloat && m.sliceFrom != null && m.sliceLen != null) {
        var pk2 = packStereoI16(segL, segR, m.sliceFrom | 0, m.sliceLen | 0);
        self.postMessage({ op: "mdxIstft", id: m.id, i16: pk2.i16, wrote: pk2.wrote, peak: pk2.peak, clipped: pk2.clipped, samples: pk2.samples, istftMs: istftMs, wIn: wIn, wOut: epochNow() }, [pk2.i16.buffer]);
      } else {
        self.postMessage({ op: "mdxIstft", id: m.id, l: segL, r: segR, istftMs: istftMs, wIn: wIn, wOut: epochNow() }, [segL.buffer, segR.buffer]);
      }
    } else {
      throw new Error("Perintah DSP tidak dikenal: " + m.op);
    }
  } catch (e) {
    self.postMessage({ op: "error", id: m.id, message: (e && (e.message || String(e))) || "Error DSP", stack: (e && e.stack) || "" });
  }
};

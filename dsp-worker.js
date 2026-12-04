/* dsp-worker.js (pipeline DSP-GPU, 10.20.2)
   Worker khusus kerja CPU Spleeter (STFT dan masker+ISTFT), tanpa ONNX Runtime.
   Tanpa keadaan: tiap pesan membawa semua yang dibutuhkan, buffer besar dipindah (transfer), bukan disalin.
   Dipakai hanya bila saklar "Tumpang tindih DSP-GPU" nyala. Setiap balasan membawa id pesan. */
importScripts("dsp.js?v=1031", "spleeter-stages.js?v=1031");
/* 10.20.2, diagnostik saja: jam epoch Worker (timeOrigin + now) untuk memisahkan biaya pesan dari biaya hitung.
   null bila peramban tidak menyediakannya; hasil audio tidak dipengaruhi. */
function epochNow() {
  try { if (self.performance && performance.timeOrigin) return performance.timeOrigin + performance.now(); } catch (e) {}
  return null;
}
var BOOT_EPOCH = epochNow();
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
      var y = SpStages.synthesize(left, right, m.frames, m.splits, m.v, m.g, m.n);
      self.postMessage({ op: "istft", id: m.id, l: y.l, r: y.r, istftMs: y.istftMs, outSamples: y.outSamples, wIn: wIn, wOut: epochNow() }, [y.l.buffer, y.r.buffer]);
    } else {
      throw new Error("Perintah DSP tidak dikenal: " + m.op);
    }
  } catch (e) {
    self.postMessage({ op: "error", id: m.id, message: (e && (e.message || String(e))) || "Error DSP", stack: (e && e.stack) || "" });
  }
};

/* dsp-worker.js (prototipe pipeline, 10.19.5-pipe1)
   Worker khusus kerja CPU Spleeter (STFT dan masker+ISTFT), tanpa ONNX Runtime.
   Tanpa keadaan: tiap pesan membawa semua yang dibutuhkan, buffer besar dipindah (transfer), bukan disalin.
   Dipakai hanya bila saklar "Tumpang tindih DSP-GPU" nyala. Setiap balasan membawa id pesan. */
importScripts("dsp.js?v=1028", "spleeter-stages.js?v=1028");
self.onmessage = function (ev) {
  var m = ev.data;
  if (!m) return;
  try {
    if (m.op === "stft") {
      var L = m.l instanceof Float32Array ? m.l : new Float32Array(m.l);
      var R = m.r instanceof Float32Array ? m.r : new Float32Array(m.r);
      var a = SpStages.analyze(L, R);
      var out = {
        op: "stft", id: m.id, frames: a.frames, splits: a.splits, bins: a.left.bins, stftMs: a.stftMs,
        mag: a.mag, lRe: a.left.real, lIm: a.left.imag, rRe: a.right.real, rIm: a.right.imag, n: L.length
      };
      self.postMessage(out, [a.mag.buffer, a.left.real.buffer, a.left.imag.buffer, a.right.real.buffer, a.right.imag.buffer]);
    } else if (m.op === "istft") {
      var left = { real: m.lRe, imag: m.lIm, frames: m.frames, bins: m.bins };
      var right = { real: m.rRe, imag: m.rIm, frames: m.frames, bins: m.bins };
      var y = SpStages.synthesize(left, right, m.frames, m.splits, m.v, m.g, m.n);
      self.postMessage({ op: "istft", id: m.id, l: y.l, r: y.r, istftMs: y.istftMs, outSamples: y.outSamples }, [y.l.buffer, y.r.buffer]);
    } else {
      throw new Error("Perintah DSP tidak dikenal: " + m.op);
    }
  } catch (e) {
    self.postMessage({ op: "error", id: m.id, message: (e && (e.message || String(e))) || "Error DSP", stack: (e && e.stack) || "" });
  }
};

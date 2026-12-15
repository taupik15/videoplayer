/* spleeter-stages.js (pipeline DSP-GPU, 10.20.1)
   Tahap CPU Spleeter yang dipisah dari runSpleeterInner di worker.js, rumusnya disalin apa adanya:
   analyze    = STFT kiri/kanan + magnitudo [2, splits, 512, 1024]
   synthesize = masker dari keluaran model vokal dan pembanding + ISTFT
   Dipakai dsp-worker.js (halaman) dan tes Node. Jalur bawaan (worker.js) tidak memanggil berkas ini. */
(function (root) {
  "use strict";
  var N = 4096, HOP = 1024;
  function dsp() {
    var d = root.Dsp || (typeof require === "function" ? require("./dsp.js") : null);
    if (!d) throw new Error("Dsp belum dimuat");
    return d;
  }
  function analyze(L, R) {
    var Dsp = dsp();
    var win = Dsp.hannPeriodic(N);
    var t0 = performance.now();
    var st = Dsp.stftCenterFalseStereo
      ? Dsp.stftCenterFalseStereo(L, R, N, HOP, win)
      : { left: Dsp.stftCenterFalse(L, N, HOP, win), right: Dsp.stftCenterFalse(R, N, HOP, win) };
    var left = st.left, right = st.right;
    var stftMs = performance.now() - t0;
    var frames = left.frames;
    if (frames !== right.frames) throw new Error("Jumlah bingkai kiri dan kanan berbeda");
    if (frames < 1) throw new Error("Audio terlalu pendek untuk FFT Spleeter (minimal sekitar 0,1 detik)");
    var padFrames = frames % 512 === 0 ? 0 : 512 - (frames % 512);
    var splits = (frames + padFrames) / 512;
    var mag = new Float32Array(2 * splits * 512 * 1024);
    for (var c = 0; c < 2; c++) {
      var spec = c === 0 ? left : right;
      var sRe = spec.real, sIm = spec.imag, bins = spec.bins;
      for (var t = 0; t < frames; t++) {
        var s = (t / 512) | 0, ti = t % 512;
        var dst = ((c * splits + s) * 512 + ti) * 1024;
        var src = t * bins;
        for (var f = 0; f < 1024; f++) {
          var re = sRe[src + f], im = sIm[src + f];
          mag[dst + f] = Math.sqrt(re * re + im * im);
        }
      }
    }
    return { left: left, right: right, frames: frames, splits: splits, mag: mag, stftMs: stftMs };
  }
  /* left/right: { real, imag, frames, bins } dari analyze; v dan g: Float32Array keluaran model. n: panjang masukan PCM. */
  function synthesize(left, right, frames, splits, vData, guideData, n) {
    var Dsp = dsp();
    var win = Dsp.hannPeriodic(N);
    var hasGuide = guideData != null;
    if (hasGuide && vData.length !== guideData.length) throw new Error("Bentuk keluaran model vokal dan pembanding tidak sama");
    var t0 = performance.now();
    for (var ch = 0; ch < 2; ch++) {
      var sp = ch === 0 ? left : right;
      var spRe = sp.real, spIm = sp.imag, bins = sp.bins;
      for (var t2 = 0; t2 < frames; t2++) {
        var s2 = (t2 / 512) | 0, ti2 = t2 % 512;
        var base = ((ch * splits + s2) * 512 + ti2) * 1024;
        var sb = t2 * bins;
        if (hasGuide) {
          for (var f2 = 0; f2 < 1024; f2++) {
            var vv = vData[base + f2], aa = guideData[base + f2];
            var v2 = vv * vv, a2 = aa * aa;
            var msk = (v2 + 5e-11) / (v2 + a2 + 1e-10);
            if (!isFinite(msk)) msk = 0;
            spRe[sb + f2] *= msk;
            spIm[sb + f2] *= msk;
          }
        } else {
          for (var f2 = 0; f2 < 1024; f2++) {
            var msk2 = vData[base + f2];
            spRe[sb + f2] *= msk2;
            spIm[sb + f2] *= msk2;
          }
        }
        for (var f3 = 1024; f3 < bins; f3++) { spRe[sb + f3] = 0; spIm[sb + f3] = 0; }
      }
    }
    var yL, yR;
    if (Dsp.istftCenterFalseStereo) {
      var ys = Dsp.istftCenterFalseStereo(left.real, left.imag, right.real, right.imag, frames, N, HOP, win);
      yL = ys.l; yR = ys.r;
    } else {
      yL = Dsp.istftCenterFalse(left.real, left.imag, frames, N, HOP, win);
      yR = Dsp.istftCenterFalse(right.real, right.imag, frames, N, HOP, win);
    }
    var istftMs = performance.now() - t0;
    var outL = new Float32Array(n), outR = new Float32Array(n);
    var copyN = Math.min(n, yL.length, yR.length);
    outL.set(yL.subarray(0, copyN));
    outR.set(yR.subarray(0, copyN));
    return { l: outL, r: outR, istftMs: istftMs, outSamples: copyN };
  }
  var api = { analyze: analyze, synthesize: synthesize };
  root.SpStages = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

/* pipeline.js (prototipe, 10.19.5-pipe1)
   Driver pipeline per bagian untuk Spleeter + WebGPU: STFT jendela s+1 dan ISTFT jendela s-1 berjalan di worker DSP
   saat jendela s diinferensi di worker model. Urutan tulis tetap menaik, hasil tiap jendela tidak berubah.
   Ketergantungan disuntik lewat o supaya bisa diuji di Node tanpa DOM:
     subCount, launchStft(s) -> Promise<a|null>, infer(s, a) -> Promise<inf|null>, istft(s, a, inf) -> Promise<job>,
     write(s, a, job) -> Promise, beforeWindow() -> Promise, shouldStop() -> bool.
   a = null atau inf = null berarti dihentikan. Kesalahan dilempar ke pemanggil (pemanggil yang mematikan worker). */
(function (root) {
  "use strict";
  async function run(o) {
    var finished = true, prev = null, nextA = null, inFlight = 0, maxInFlight = 0;
    function begin() { inFlight++; if (inFlight > maxInFlight) maxInFlight = inFlight; }
    function guard(p) { p.catch(function () {}); return p; }
    if (o.subCount > 0) { begin(); nextA = guard(o.launchStft(0)); }
    for (var s = 0; s < o.subCount; s++) {
      await o.beforeWindow();
      if (o.shouldStop()) { finished = false; break; }
      var a = await nextA;
      if (!a) { finished = false; break; }
      if (s + 1 < o.subCount) { begin(); nextA = guard(o.launchStft(s + 1)); }
      var inf = await o.infer(s, a);
      if (!inf) { finished = false; break; }
      var job = guard(o.istft(s, a, inf));
      a = null; inf = null;
      if (prev) {
        var pj = await prev.job;
        await o.write(prev.s, pj);
        inFlight--;
        prev = null;
      }
      prev = { s: s, job: job };
    }
    if (finished && prev) {
      var lj = await prev.job;
      await o.write(prev.s, lj);
      inFlight--;
      prev = null;
    }
    return { finished: finished, maxInFlight: maxInFlight };
  }
  var api = { run: run };
  root.SpPipeline = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

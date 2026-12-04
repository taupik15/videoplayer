/* VideoPlayer v10.21.0 — Tema Light Cream (bawaan), Gelap AMOLED (#000000), dan Ikuti Sistem.
   Hanya lapisan tampilan: tidak menyentuh DSP, worker, exporter, atau jalur proses.
   Dimuat di <head> agar tema terpasang sebelum halaman digambar (tanpa kedipan).
   Pilihan disimpan di kunci `videoplayer-v10-theme`; kunci riwayat dan PROCESS_SETTINGS_KEY tidak disentuh. */
(function (root) {
  "use strict";

  var KEY = "videoplayer-v10-theme";
  var PREFS = ["light", "dark", "auto"];
  /* Harus sama dengan --page di CSS untuk tiap tema. */
  var COLORS = { light: "#f7f3eb", dark: "#000000" };
  var NAMES = { light: "Terang (Light Cream)", dark: "Gelap (AMOLED)", auto: "Ikuti sistem" };

  function cleanPref(v) { return PREFS.indexOf(v) >= 0 ? v : "light"; }
  function resolve(pref, prefersDark) {
    pref = cleanPref(pref);
    return pref === "auto" ? (prefersDark ? "dark" : "light") : pref;
  }
  function readPref(storage) {
    try { return cleanPref(storage && storage.getItem(KEY)); } catch (e) { return "light"; }
  }
  function writePref(storage, pref) {
    pref = cleanPref(pref);
    try {
      if (!storage) return false;
      if (pref === "light") storage.removeItem(KEY); else storage.setItem(KEY, pref);
      return true;
    } catch (e) { return false; }
  }
  function prefersDark(win) {
    try { return !!(win && win.matchMedia && win.matchMedia("(prefers-color-scheme: dark)").matches); } catch (e) { return false; }
  }
  /* light (bawaan) & dark (AMOLED): pasang data-theme eksplisit. auto: hapus data-theme agar CSS mengikuti sistem. */
  function apply(doc, pref, dark) {
    pref = cleanPref(pref);
    var resolved = resolve(pref, dark);
    var el = doc && doc.documentElement;
    if (el) {
      if (pref === "auto") el.removeAttribute("data-theme");
      else el.setAttribute("data-theme", pref);
    }
    var tc = doc && doc.querySelector && doc.querySelector('meta[name="theme-color"]');
    if (tc) tc.setAttribute("content", COLORS[resolved]);
    var cs = doc && doc.querySelector && doc.querySelector('meta[name="color-scheme"]');
    if (cs) cs.setAttribute("content", pref === "auto" ? "light dark" : pref);
    return resolved;
  }
  function describe(pref, resolved) {
    pref = cleanPref(pref);
    if (pref === "auto") {
      return "Ikuti sistem perangkat (saat ini " + (resolved === "dark" ? "gelap AMOLED" : "terang Light Cream") + ").";
    }
    if (pref === "dark") {
      return "Tema gelap AMOLED hitam pekat (#000000) aktif terus untuk hemat daya layar OLED.";
    }
    return "Tema terang Light Cream / Beige (bawaan) aktif terus, nyaman dibaca di siang maupun malam.";
  }

  var api = {
    KEY: KEY, PREFS: PREFS, COLORS: COLORS, NAMES: NAMES,
    cleanPref: cleanPref, resolve: resolve, readPref: readPref, writePref: writePref,
    prefersDark: prefersDark, apply: apply, describe: describe
  };

  /* Pemakaian di browser: pasang segera, ikuti perubahan perangkat saat mode Ikuti sistem. */
  function boot(win) {
    var doc = win.document, store = null, listeners = [];
    try { store = win.localStorage; } catch (e) { store = null; }
    var pref = readPref(store), resolved = apply(doc, pref, prefersDark(win));
    function notify() { listeners.slice().forEach(function (fn) { try { fn({ pref: pref, resolved: resolved }); } catch (e) {} }); }
    try {
      var mq = win.matchMedia && win.matchMedia("(prefers-color-scheme: dark)");
      var onMq = function () { if (pref === "auto") { resolved = apply(doc, pref, prefersDark(win)); notify(); } };
      if (mq && mq.addEventListener) mq.addEventListener("change", onMq);
      else if (mq && mq.addListener) mq.addListener(onMq);
    } catch (e) {}
    return {
      state: function () { return { pref: pref, resolved: resolved }; },
      set: function (next) {
        pref = cleanPref(next);
        writePref(store, pref);
        resolved = apply(doc, pref, prefersDark(win));
        notify();
        return resolved;
      },
      onChange: function (fn) { if (typeof fn === "function") listeners.push(fn); }
    };
  }

  if (typeof module !== "undefined" && module.exports) { api.boot = boot; module.exports = api; }
  else if (root && root.document) {
    var live = boot(root);
    api.state = live.state; api.set = live.set; api.onChange = live.onChange;
    root.VPTheme = api;
  }
})(typeof self !== "undefined" ? self : this);

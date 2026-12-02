/* VideoPlayer v10.17.0 — Fase F: tema terang/gelap/otomatis.
   Hanya lapisan tampilan: tidak menyentuh DSP, worker, exporter, atau jalur proses.
   Dimuat di <head> agar tema terpasang sebelum halaman digambar (tanpa kedipan).
   Pilihan disimpan di kunci terpisah `videoplayer-v10-theme`; kunci riwayat dan
   PROCESS_SETTINGS_KEY tidak disentuh. Bila penyimpanan gagal, tema tetap berlaku untuk sesi ini. */
(function (root) {
  "use strict";

  var KEY = "videoplayer-v10-theme";
  var PREFS = ["auto", "light", "dark"];
  /* Harus sama dengan --page di CSS untuk tiap tema (diperiksa tes). */
  var COLORS = { light: "#f8f5ed", dark: "#1a1713" };
  var NAMES = { auto: "Otomatis", light: "Terang", dark: "Gelap" };

  function cleanPref(v) { return PREFS.indexOf(v) >= 0 ? v : "auto"; }
  function resolve(pref, prefersDark) {
    pref = cleanPref(pref);
    return pref === "auto" ? (prefersDark ? "dark" : "light") : pref;
  }
  function readPref(storage) {
    try { return cleanPref(storage && storage.getItem(KEY)); } catch (e) { return "auto"; }
  }
  function writePref(storage, pref) {
    pref = cleanPref(pref);
    try {
      if (!storage) return false;
      if (pref === "auto") storage.removeItem(KEY); else storage.setItem(KEY, pref);
      return true;
    } catch (e) { return false; }
  }
  function prefersDark(win) {
    try { return !!(win && win.matchMedia && win.matchMedia("(prefers-color-scheme: dark)").matches); } catch (e) { return false; }
  }
  /* Auto: atribut data-theme dihapus, CSS mengikuti prefers-color-scheme. Manual: atribut dipasang. */
  function apply(doc, pref, dark) {
    pref = cleanPref(pref);
    var resolved = resolve(pref, dark);
    var el = doc && doc.documentElement;
    if (el) { if (pref === "auto") el.removeAttribute("data-theme"); else el.setAttribute("data-theme", pref); }
    var tc = doc && doc.querySelector && doc.querySelector('meta[name="theme-color"]');
    if (tc) tc.setAttribute("content", COLORS[resolved]);
    var cs = doc && doc.querySelector && doc.querySelector('meta[name="color-scheme"]');
    if (cs) cs.setAttribute("content", pref === "auto" ? "light dark" : pref);
    return resolved;
  }
  function describe(pref, resolved) {
    pref = cleanPref(pref);
    return pref === "auto"
      ? "Otomatis: mengikuti pengaturan perangkat (sekarang " + (resolved === "dark" ? "gelap" : "terang") + ")."
      : "Tampilan " + NAMES[pref].toLowerCase() + " dipakai terus, tidak mengikuti perangkat.";
  }

  var api = {
    KEY: KEY, PREFS: PREFS, COLORS: COLORS, NAMES: NAMES,
    cleanPref: cleanPref, resolve: resolve, readPref: readPref, writePref: writePref,
    prefersDark: prefersDark, apply: apply, describe: describe
  };

  /* Pemakaian di browser: pasang segera, ikuti perubahan perangkat saat mode Otomatis. */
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

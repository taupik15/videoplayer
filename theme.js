/* VideoPlayer v13.2.1 — Tema Terang Liquid Glass (bawaan), Gelap Midnight Glass, dan Ikuti Sistem.
   Hanya lapisan tema: tidak menyentuh DSP, worker, exporter, atau jalur proses.
   Dimuat di <head> agar tema terpasang sebelum halaman digambar (tanpa kedipan).
   Pilihan disimpan di kunci `videoplayer-v10-theme`; kunci riwayat dan PROCESS_SETTINGS_KEY tidak disentuh. */
(function (root) {
  "use strict";

  var KEY = "videoplayer-v10-theme";
  var PREFS = ["light", "dark", "auto"];
  var COLORS = { light: "#e7eff9", dark: "#050811" };
  var NAMES = { light: "Terang (Liquid Glass)", dark: "Gelap (Midnight Glass)", auto: "Ikuti sistem" };

  function cleanPref(v) { return PREFS.indexOf(v) >= 0 ? v : "light"; }
  function resolve(pref, prefersDark) { pref = cleanPref(pref); return pref === "auto" ? (prefersDark ? "dark" : "light") : pref; }
  function readPref(storage) { try { return cleanPref(storage && storage.getItem(KEY)); } catch (e) { return "light"; } }
  function writePref(storage, pref) {
    pref = cleanPref(pref);
    try { if (!storage) return false; if (pref === "light") storage.removeItem(KEY); else storage.setItem(KEY, pref); return true; }
    catch (e) { return false; }
  }
  function prefersDark(win) { try { return !!(win && win.matchMedia && win.matchMedia("(prefers-color-scheme: dark)").matches); } catch (e) { return false; } }
  function apply(doc, pref, dark) {
    pref = cleanPref(pref); var resolved = resolve(pref, dark), el = doc && doc.documentElement;
    if (el) { if (pref === "auto") el.removeAttribute("data-theme"); else el.setAttribute("data-theme", pref); }
    var tc = doc && doc.querySelector && doc.querySelector('meta[name="theme-color"]');
    if (tc && tc.getAttribute("content") !== COLORS[resolved]) {
      if (tc.parentNode && doc.createElement) {
        var nextTc = doc.createElement("meta");
        nextTc.setAttribute("name", "theme-color");
        nextTc.setAttribute("content", COLORS[resolved]);
        tc.parentNode.replaceChild(nextTc, tc);
      } else {
        tc.setAttribute("content", COLORS[resolved]);
      }
    }
    var sb = doc && doc.querySelector && doc.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (sb) sb.setAttribute("content", resolved === "dark" ? "black" : "default");
    var cs = doc && doc.querySelector && doc.querySelector('meta[name="color-scheme"]');
    if (cs) cs.setAttribute("content", pref === "auto" ? "light dark" : pref);
    return resolved;
  }
  function describe(pref, resolved) {
    pref = cleanPref(pref);
    if (pref === "auto") return "Ikuti sistem perangkat (saat ini " + (resolved === "dark" ? "gelap Midnight Glass" : "terang Liquid Glass") + ").";
    if (pref === "dark") return "Tema gelap Midnight Glass aktif terus untuk hemat daya layar OLED.";
    return "Tema terang Liquid Glass (bawaan) aktif terus, jernih di siang maupun malam.";
  }

  var api = {
    KEY: KEY, PREFS: PREFS, COLORS: COLORS, NAMES: NAMES,
    cleanPref: cleanPref, resolve: resolve, readPref: readPref, writePref: writePref,
    prefersDark: prefersDark, apply: apply, describe: describe
  };

  function boot(win) {
    var doc = win.document, store = null, listeners = [];
    try { store = win.localStorage; } catch (e) { store = null; }
    var pref = readPref(store), resolved = apply(doc, pref, prefersDark(win));
    function notify() { listeners.slice().forEach(function (fn) { try { fn({ pref: pref, resolved: resolved }); } catch (e) {} }); }
    try {
      var mq = win.matchMedia && win.matchMedia("(prefers-color-scheme: dark)");
      var onMq = function () { if (pref === "auto") { resolved = apply(doc, pref, prefersDark(win)); notify(); } };
      if (mq && mq.addEventListener) mq.addEventListener("change", onMq); else if (mq && mq.addListener) mq.addListener(onMq);
    } catch (e) {}
    return {
      state: function () { return { pref: pref, resolved: resolved }; },
      set: function (next) { pref = cleanPref(next); writePref(store, pref); resolved = apply(doc, pref, prefersDark(win)); notify(); return resolved; },
      onChange: function (fn) { if (typeof fn === "function") listeners.push(fn); }
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    api.boot = boot;
    module.exports = api;
  } else if (root && root.document) {
    var live = boot(root);
    api.state = live.state;
    api.set = live.set;
    api.onChange = live.onChange;
    root.VPTheme = api;
  }
})(typeof self !== "undefined" ? self : this);

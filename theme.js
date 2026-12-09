/* VideoPlayer v11.0.0 — Tema Light Cream (bawaan), Gelap AMOLED (#000000), dan Ikuti Sistem,
   serta integrasi navigasi Video Translator.
   Hanya lapisan tampilan & shell navigasi: tidak menyentuh DSP, worker, exporter, atau jalur proses.
   Dimuat di <head> agar tema terpasang sebelum halaman digambar (tanpa kedipan).
   Pilihan disimpan di kunci `videoplayer-v10-theme`; kunci riwayat dan PROCESS_SETTINGS_KEY tidak disentuh. */
(function (root) {
  "use strict";

  var KEY = "videoplayer-v10-theme";
  var PREFS = ["light", "dark", "auto"];
  var COLORS = { light: "#f6f2ea", dark: "#000000" };
  var NAMES = { light: "Terang (Light Cream)", dark: "Gelap (AMOLED)", auto: "Ikuti sistem" };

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
    if (tc) tc.setAttribute("content", COLORS[resolved]);
    var cs = doc && doc.querySelector && doc.querySelector('meta[name="color-scheme"]');
    if (cs) cs.setAttribute("content", pref === "auto" ? "light dark" : pref);
    return resolved;
  }
  function describe(pref, resolved) {
    pref = cleanPref(pref);
    if (pref === "auto") return "Ikuti sistem perangkat (saat ini " + (resolved === "dark" ? "gelap AMOLED" : "terang Light Cream") + ").";
    if (pref === "dark") return "Tema gelap AMOLED hitam pekat (#000000) aktif terus untuk hemat daya layar OLED.";
    return "Tema terang Light Cream / Beige (bawaan) aktif terus, nyaman dibaca di siang maupun malam.";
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

  function pauseMediaIn(container) {
    if (!container || !container.querySelectorAll) return;
    Array.prototype.forEach.call(container.querySelectorAll("audio, video"), function (el) {
      try { if (!el.paused) el.pause(); } catch (e) {}
    });
  }

  function installVideoTranslator(win) {
    var doc = win.document;
    function mountShell() {
      if (!doc || doc.getElementById("videoTranslatorView")) return;
      var nav = doc.querySelector("main > nav.app-nav"), vocal = doc.getElementById("vocalView");
      if (!nav || !vocal) return;

      var assetV = String(win.ASSET_V || "1100");
      var button = doc.getElementById("navVideoTranslator");
      if (!button) {
        button = doc.createElement("button");
        button.type = "button";
        button.id = "navVideoTranslator";
        button.className = "nav-tab";
        button.setAttribute("aria-controls", "videoTranslatorView");
        button.setAttribute("aria-label", "Buka Video Translator");
        button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16v11H4zM8 20h8M12 16v4M8 9h8M8 12h5"/></svg><span>Translator</span>';
        var guide = doc.getElementById("navGuide");
        nav.insertBefore(button, guide || null);
      }
      nav.classList.add("has-video-translator");

      if (!doc.querySelector('link[data-vt-styles="1"]')) {
        var style = doc.createElement("link");
        style.rel = "stylesheet";
        style.dataset.vtStyles = "1";
        style.href = new URL("video-translator/styles.css?v=" + encodeURIComponent(assetV), doc.baseURI).href;
        doc.head.appendChild(style);
      }

      var view = doc.createElement("section");
      view.id = "videoTranslatorView";
      view.className = "app-view";
      view.hidden = true;
      view.setAttribute("aria-labelledby", "vtHeading");
      view.tabIndex = -1;
      vocal.insertAdjacentElement("afterend", view);

      var home = nav.querySelector('a.nav-tab[href="./"]'), actionBar = doc.querySelector(".action-bar");
      var actionWasHidden = actionBar ? actionBar.hidden : false;
      var appStarted = false, loadingScript = false;

      function setActive(tab) {
        Array.prototype.forEach.call(nav.querySelectorAll(".nav-tab"), function (item) {
          item.classList.toggle("is-active", item === tab);
          if (item === home || item === button) {
            if (item === tab) item.setAttribute("aria-current", "page");
            else item.removeAttribute("aria-current");
          }
        });
      }

      function openView() {
        pauseMediaIn(vocal);
        vocal.hidden = true;
        view.hidden = false;
        if (actionBar) { actionWasHidden = actionBar.hidden; actionBar.hidden = true; }
        setActive(button);
        try {
          if (win.location && win.location.hash !== "#translator" && win.history && win.history.replaceState) {
            win.history.replaceState(null, "", "#translator");
          }
        } catch (e) {}
        view.focus({ preventScroll: true });
        if (!appStarted && !loadingScript) {
          loadingScript = true;
          var script = doc.createElement("script");
          script.src = new URL("video-translator/app.js?v=" + encodeURIComponent(assetV), doc.baseURI).href;
          script.onload = function () {
            loadingScript = false;
            if (win.VideoTranslatorApp && typeof win.VideoTranslatorApp.mount === "function") {
              win.VideoTranslatorApp.mount(view);
              appStarted = true;
            }
          };
          script.onerror = function () {
            loadingScript = false;
            view.innerHTML = '<div class="vt-card"><strong>Video Translator gagal dimuat.</strong><p class="vt-muted">Periksa koneksi saat pembaruan pertama, lalu muat ulang halaman.</p></div>';
          };
          doc.head.appendChild(script);
        }
      }

      function closeView() {
        pauseMediaIn(view);
        view.hidden = true;
        vocal.hidden = false;
        if (actionBar) actionBar.hidden = actionWasHidden;
        setActive(home);
        try {
          if (win.location && win.location.hash === "#translator" && win.history && win.history.replaceState) {
            win.history.replaceState(null, "", win.location.pathname + win.location.search);
          }
        } catch (e) {}
        vocal.focus({ preventScroll: true });
      }

      button.addEventListener("click", openView);
      nav.addEventListener("click", function (event) {
        var target = event.target && event.target.closest ? event.target.closest('a.nav-tab[href="./"]') : null;
        if (target && !view.hidden) { event.preventDefault(); closeView(); }
      }, true);

      win.VideoTranslatorShell = { open: openView, close: closeView, view: view };

      if (win.location && win.location.hash === "#translator") {
        openView();
      }
      win.addEventListener("hashchange", function () {
        if (win.location && win.location.hash === "#translator") {
          if (view.hidden) openView();
        } else if (!view.hidden) {
          closeView();
        }
      });
    }

    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", mountShell, { once: true });
    else mountShell();
  }

  if (root && root.document) installVideoTranslator(root);
})(typeof self !== "undefined" ? self : this);

/* VideoPlayer v12.0.1 — Studio Shell, Waveform Deck, Inspector Controls & Media Library Controller.
 * Pure UI & orchestration layer; does not modify DSP, ONNX, Worker, or client-side export pipelines. */
(function (root) {
  "use strict";

  var doc = root.document;
  if (!doc) return;

  function $(id) { return doc.getElementById(id); }
  function fmtSec(sec) {
    var s = Math.max(0, Number(sec) || 0);
    var m = Math.floor(s / 60), r = Math.floor(s % 60);
    return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
  }
  function fmtBytes(b) {
    var n = Number(b);
    if (!Number.isFinite(n) || n < 0) return "—";
    var u = ["B", "KB", "MB", "GB"], i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i ? n.toFixed(1) : String(Math.round(n))) + " " + u[i];
  }
  function isMobileDevice() {
    var ua = (root.navigator && root.navigator.userAgent) || "";
    var touchMac = (root.navigator && root.navigator.platform === "MacIntel" && (root.navigator.maxTouchPoints || 0) > 1);
    return /iPhone|iPad|iPod|Android|Mobile/i.test(ua) || touchMac;
  }
  function pauseMediaIn(el) {
    if (!el || !el.querySelectorAll) return;
    /* Pause master video/audio elements; companion audio (#vviewAudio, #petikPreviewAudio)
       stops automatically through its master video's pause binding. */
    var coord = root.VPMediaCoordinator;
    Array.prototype.forEach.call(el.querySelectorAll("video, audio"), function (m) {
      if (coord && typeof coord.isCompanionElement === "function" && coord.isCompanionElement(m)) return;
      try { if (!m.paused) m.pause(); } catch (e) {}
    });
  }

  function extractPeaksFromFloat32(samples, bars) {
    bars = bars || 96;
    if (!samples || !samples.length) return null;
    var block = Math.max(1, Math.floor(samples.length / bars));
    var peaks = new Float32Array(bars);
    var maxP = 0.001;
    for (var i = 0; i < bars; i++) {
      var start = i * block;
      var end = Math.min(samples.length, start + block);
      var step = Math.max(1, Math.floor((end - start) / 256));
      var peak = 0;
      for (var j = start; j < end; j += step) {
        var v = Math.abs(samples[j]);
        if (v > peak) peak = v;
      }
      peaks[i] = peak;
      if (peak > maxP) maxP = peak;
    }
    for (var k = 0; k < bars; k++) peaks[k] = peaks[k] / maxP;
    return peaks;
  }

  function boot() {
    var vocalView = $("vocalView");
    var libraryView = $("libraryView");
    var topbarTitle = $("studioViewTitle");
    var actionBar = $("actionBar");
    var activeWorkspace = "vocal";
    var actionWasHidden = actionBar ? actionBar.hidden : false;
    var vtAppStarted = false, vtLoading = false;

    /* ---------- 0. Register Independent Master Media Players for Exclusive Playback ---------- */
    if (root.VPMediaCoordinator && root.VPMediaCoordinator.shared) {
      var mc = root.VPMediaCoordinator.shared;
      ["player", "vview", "petikPreviewVideo"].forEach(function (id) {
        var el = $(id);
        if (el) mc.register(el);
      });
    }

    /* ---------- 1. Workspace Navigation (Vocal Studio / Video Translator / Media Library) ---------- */
    function ensureTranslatorView() {
      var view = $("videoTranslatorView");
      if (view) return view;
      view = doc.createElement("section");
      view.id = "videoTranslatorView";
      view.className = "app-view";
      view.hidden = true;
      view.setAttribute("aria-labelledby", "vtHeading");
      view.tabIndex = -1;
      if (vocalView && vocalView.parentNode) {
        vocalView.insertAdjacentElement("afterend", view);
      }
      return view;
    }

    function ensureTranslatorAssets() {
      var assetV = String(root.ASSET_V || "1201");
      if (!doc.querySelector('link[data-vt-styles="1"]')) {
        var link = doc.createElement("link");
        link.rel = "stylesheet";
        link.dataset.vtStyles = "1";
        link.href = new URL("video-translator/styles.css?v=" + encodeURIComponent(assetV), doc.baseURI).href;
        doc.head.appendChild(link);
      }
      var view = ensureTranslatorView();
      if (!vtAppStarted && !vtLoading) {
        vtLoading = true;
        var script = doc.createElement("script");
        script.src = new URL("video-translator/app.js?v=" + encodeURIComponent(assetV), doc.baseURI).href;
        script.onload = function () {
          vtLoading = false;
          if (root.VideoTranslatorApp && typeof root.VideoTranslatorApp.mount === "function") {
            root.VideoTranslatorApp.mount(view);
            vtAppStarted = true;
          }
        };
        script.onerror = function () {
          vtLoading = false;
          view.innerHTML = '<div class="vt-card"><strong>Video Translator gagal dimuat.</strong><p class="vt-muted">Periksa koneksi saat pembaruan pertama, lalu muat ulang halaman.</p></div>';
        };
        doc.head.appendChild(script);
      }
    }

    function setNavActive(name) {
      Array.prototype.forEach.call(doc.querySelectorAll("[data-ws-nav]"), function (el) {
        var match = el.getAttribute("data-ws-nav") === name;
        el.classList.toggle("is-active", match);
        if (match) el.setAttribute("aria-current", "page");
        else el.removeAttribute("aria-current");
      });
    }

    function switchWorkspace(name, updateHash) {
      if (name !== "vocal" && name !== "translator" && name !== "library") name = "vocal";
      var vtView = ensureTranslatorView();
      if (activeWorkspace === "vocal" && name !== "vocal") pauseMediaIn(vocalView);
      if (activeWorkspace === "translator" && name !== "translator") pauseMediaIn(vtView);
      if (activeWorkspace === "library" && name !== "library") pauseMediaIn(libraryView);

      activeWorkspace = name;
      if (vocalView) vocalView.hidden = name !== "vocal";
      if (vtView) vtView.hidden = name !== "translator";
      if (libraryView) libraryView.hidden = name !== "library";

      if (actionBar) {
        if (name === "vocal") actionBar.hidden = actionWasHidden;
        else { actionWasHidden = actionBar.hidden; actionBar.hidden = true; }
      }

      setNavActive(name);
      if (topbarTitle) {
        topbarTitle.textContent = name === "vocal" ? "Vocal Studio"
          : (name === "translator" ? "Video Translator" : "Media Library");
      }

      if (name === "translator") ensureTranslatorAssets();
      if (name === "library") renderLibrary();

      if (updateHash !== false) {
        try {
          var targetHash = name === "vocal" ? "" : ("#" + name);
          if (root.history && root.history.replaceState) {
            root.history.replaceState(null, "", root.location.pathname + root.location.search + targetHash);
          }
        } catch (e) {}
      }

      var targetEl = name === "vocal" ? vocalView : (name === "translator" ? vtView : libraryView);
      if (targetEl) targetEl.focus({ preventScroll: true });
    }

    Array.prototype.forEach.call(doc.querySelectorAll("[data-ws-nav]"), function (btn) {
      btn.addEventListener("click", function (ev) {
        var ws = btn.getAttribute("data-ws-nav");
        if (ws === "petik") return;
        ev.preventDefault();
        switchWorkspace(ws, true);
      });
    });

    root.VideoTranslatorShell = {
      open: function () { switchWorkspace("translator", true); },
      close: function () { switchWorkspace("vocal", true); },
      openLibrary: function () { switchWorkspace("library", true); },
      switchWorkspace: switchWorkspace
    };

    /* Topbar & Sidebar utility shortcuts */
    var quickGuide = $("topbarGuide"), navGuide = $("navGuide");
    if (quickGuide && navGuide) quickGuide.addEventListener("click", function () { navGuide.click(); });
    var quickSettings = $("topbarSettings"), navSettings = $("navSettings");
    if (quickSettings && navSettings) quickSettings.addEventListener("click", function () { navSettings.click(); });
    var quickPerf = $("topbarPerf"), openPerfTab = $("openPerfTab"), sidePerf = $("sidePerfBtn");
    if (quickPerf && openPerfTab) quickPerf.addEventListener("click", function () { openPerfTab.click(); });
    if (sidePerf && openPerfTab) sidePerf.addEventListener("click", function () { openPerfTab.click(); });

    /* Quick Theme Toggle in Topbar */
    var themeBtn = $("topbarTheme");
    function syncThemeBtn() {
      if (!themeBtn || !root.VPTheme) return;
      var st = root.VPTheme.state();
      var isDark = st.resolved === "dark";
      themeBtn.setAttribute("aria-label", isDark ? "Ganti ke tema Light Cream" : "Ganti ke tema Gelap AMOLED");
      themeBtn.title = isDark ? "Tema: Gelap AMOLED (klik untuk Light Cream)" : "Tema: Light Cream (klik untuk Gelap AMOLED)";
      var lbl = themeBtn.querySelector("span");
      if (lbl) lbl.textContent = isDark ? "AMOLED" : "Cream";
    }
    if (themeBtn && root.VPTheme) {
      syncThemeBtn();
      themeBtn.addEventListener("click", function () {
        var cur = root.VPTheme.state().resolved;
        root.VPTheme.set(cur === "dark" ? "light" : "dark");
        syncThemeBtn();
      });
      root.VPTheme.onChange(syncThemeBtn);
    }

    /* ---------- 2. Mobile Sub-Tabs for Vocal Studio (Stage / Model / Ekspor) ---------- */
    var vocalWs = $("vocalWorkspace");
    var subTabBtns = doc.querySelectorAll("#vocalSubtabs [data-mobile-pane]");
    function setMobilePane(pane) {
      if (!vocalWs) return;
      vocalWs.setAttribute("data-mobile-pane", pane);
      Array.prototype.forEach.call(subTabBtns, function (b) {
        b.setAttribute("aria-selected", String(b.getAttribute("data-mobile-pane") === pane));
      });
    }
    Array.prototype.forEach.call(subTabBtns, function (b) {
      b.addEventListener("click", function () {
        setMobilePane(b.getAttribute("data-mobile-pane"));
      });
    });

    /* ---------- 3. Results & Export Tabbed Dock ---------- */
    var dockTabs = doc.querySelectorAll("#studioDockTabs [data-dock-panel]");
    var dockPanels = {
      result: $("resultCard"),
      export: $("exportCard"),
      video: $("vcard")
    };
    var activeDock = "result";

    function syncDockVisibility() {
      var dock = $("studioDock");
      if (!dock) return;
      var hasResult = dockPanels.result && !dockPanels.result.hidden;
      var hasExport = dockPanels.export && !dockPanels.export.hidden;
      var hasVideo = dockPanels.video && !dockPanels.video.hidden;
      var anyOpen = hasResult || hasExport || hasVideo;
      dock.hidden = !anyOpen;
      if (!anyOpen) return;

      if (activeDock === "result" && !hasResult) activeDock = hasVideo ? "video" : "export";
      if (activeDock === "export" && !hasExport) activeDock = hasResult ? "result" : "video";
      if (activeDock === "video" && !hasVideo) activeDock = hasResult ? "result" : "export";

      Array.prototype.forEach.call(dockTabs, function (btn) {
        var key = btn.getAttribute("data-dock-panel");
        var available = (key === "result" && hasResult) || (key === "export" && hasExport) || (key === "video" && hasVideo);
        btn.disabled = !available;
        btn.setAttribute("aria-selected", String(key === activeDock));
      });

      Object.keys(dockPanels).forEach(function (k) {
        var el = dockPanels[k];
        if (!el) return;
        el.style.display = (k === activeDock && !el.hidden) ? "" : "none";
      });
    }

    Array.prototype.forEach.call(dockTabs, function (btn) {
      btn.addEventListener("click", function () {
        if (btn.disabled) return;
        activeDock = btn.getAttribute("data-dock-panel");
        syncDockVisibility();
      });
    });

    if (typeof MutationObserver === "function") {
      var dockObserver = new MutationObserver(function () {
        syncDockVisibility();
      });
      Object.keys(dockPanels).forEach(function (k) {
        if (dockPanels[k]) dockObserver.observe(dockPanels[k], { attributes: true, attributeFilter: ["hidden"] });
      });
    }
    syncDockVisibility();

    /* Centralized "View Results" navigation helper (mobile pane + dock tab + post-layout scroll) */
    function openResultsPanel(opts) {
      opts = opts || {};
      var wantPanel = opts.panel || "result";
      if (activeWorkspace !== "vocal") switchWorkspace("vocal", false);
      setMobilePane("export");

      var targetCard = dockPanels[wantPanel];
      if (!targetCard || targetCard.hidden) {
        if (dockPanels.result && !dockPanels.result.hidden) { wantPanel = "result"; targetCard = dockPanels.result; }
        else if (dockPanels.export && !dockPanels.export.hidden) { wantPanel = "export"; targetCard = dockPanels.export; }
        else if (dockPanels.video && !dockPanels.video.hidden) { wantPanel = "video"; targetCard = dockPanels.video; }
      }
      activeDock = wantPanel;
      syncDockVisibility();

      if (opts.scroll === false) return targetCard || $("studioDock");
      var scrollTarget = (targetCard && !targetCard.hidden) ? targetCard : $("studioDock");
      if (!scrollTarget || scrollTarget.hidden) return null;

      var reduce = root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches;
      var doScroll = function () {
        try {
          scrollTarget.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
        } catch (e) {
          try { scrollTarget.scrollIntoView(); } catch (e2) {}
        }
      };
      if (typeof root.requestAnimationFrame === "function") {
        root.requestAnimationFrame(function () {
          root.requestAnimationFrame(doScroll);
        });
      } else {
        doScroll();
      }
      return scrollTarget;
    }

    /* ---------- 4. Inline Inspector Thread Segmented Control (1 / 2 / 3) ---------- */
    var threadSelect = $("threads");
    var threadSegBtns = doc.querySelectorAll("#inspectorThreads [data-thread-val]");
    function syncThreadSeg() {
      if (!threadSelect) return;
      var cur = String(threadSelect.value || "1");
      Array.prototype.forEach.call(threadSegBtns, function (b) {
        var val = b.getAttribute("data-thread-val");
        var exists = Array.prototype.some.call(threadSelect.options, function (o) { return o.value === val; });
        b.disabled = !exists || threadSelect.disabled;
        b.setAttribute("aria-pressed", String(cur === val));
      });
    }
    Array.prototype.forEach.call(threadSegBtns, function (b) {
      b.addEventListener("click", function () {
        if (!threadSelect || b.disabled) return;
        threadSelect.value = b.getAttribute("data-thread-val");
        threadSelect.dispatchEvent(new Event("change", { bubbles: true }));
        syncThreadSeg();
      });
    });
    if (threadSelect) {
      threadSelect.addEventListener("change", syncThreadSeg);
      if (typeof MutationObserver === "function") {
        new MutationObserver(syncThreadSeg).observe(threadSelect, { childList: true, attributes: true, attributeFilter: ["disabled"] });
      }
      setTimeout(syncThreadSeg, 150);
    }

    /* ---------- 5. Real Audio Waveform Deck (#vpWaveformCanvas) ---------- */
    var waveCanvas = $("vpWaveformCanvas");
    var waveEmpty = $("vpWaveformEmpty");
    var waveTime = $("vpWaveformTime");
    var waveTitle = $("vpWaveformTitle");
    var playerEl = $("player");
    var wavePeaks = null;
    var waveDurationSec = 0;
    var waveDecodeToken = 0;
    var lastWaveFile = null;
    var lastWaveUsedPcm = false;

    function getTimelineInfo() {
      var host = root.VPStudioHost;
      if (host && typeof host.getTimelineState === "function") {
        var st = host.getTimelineState();
        if (st && st.totalSec > 0) return st;
      }
      var dur = (playerEl && Number.isFinite(playerEl.duration) && playerEl.duration > 0)
        ? playerEl.duration
        : waveDurationSec;
      var cur = (playerEl && Number.isFinite(playerEl.currentTime)) ? playerEl.currentTime : 0;
      return { currentAbs: cur, totalSec: dur || 0, abMode: "vocal", hasMultiChunk: false };
    }

    function drawWaveform(progressRatio) {
      if (!waveCanvas) return;
      var rect = waveCanvas.getBoundingClientRect();
      var dpr = Math.min(2, root.devicePixelRatio || 1);
      var w = Math.max(200, Math.round(rect.width || 600));
      var h = Math.max(64, Math.round(rect.height || 92));
      if (waveCanvas.width !== w * dpr || waveCanvas.height !== h * dpr) {
        waveCanvas.width = w * dpr;
        waveCanvas.height = h * dpr;
      }
      var ctx = waveCanvas.getContext("2d");
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      var cs = root.getComputedStyle(doc.documentElement);
      var accent = (cs.getPropertyValue("--accent") || "#6e5132").trim();
      var mutedLine = (cs.getPropertyValue("--line-strong") || "#cdbfa9").trim();
      var midY = h / 2;

      if (!wavePeaks || !wavePeaks.length) {
        ctx.strokeStyle = mutedLine;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(12, midY);
        ctx.lineTo(w - 12, midY);
        ctx.stroke();
        ctx.restore();
        return;
      }

      var count = wavePeaks.length;
      var gap = 2;
      var barW = Math.max(2, (w - 16 - gap * (count - 1)) / count);
      var ratio = Math.max(0, Math.min(1, Number(progressRatio) || 0));
      var playX = 8 + ratio * (w - 16);

      for (var i = 0; i < count; i++) {
        var x = 8 + i * (barW + gap);
        var amp = Math.max(0.06, Math.min(1, wavePeaks[i]));
        var bh = amp * (h - 18);
        ctx.fillStyle = x <= playX ? accent : mutedLine;
        ctx.fillRect(x, midY - bh / 2, barW, bh);
      }

      if (ratio > 0 && ratio < 1) {
        ctx.fillStyle = accent;
        ctx.fillRect(playX - 1, 4, 2, h - 8);
      }
      ctx.restore();
    }

    function clearWaveform() {
      waveDecodeToken += 1;
      wavePeaks = null;
      waveDurationSec = 0;
      lastWaveFile = null;
      lastWaveUsedPcm = false;
      if (waveTitle) waveTitle.textContent = "Siap memantau audio";
      if (waveTime) waveTime.textContent = "00:00 / 00:00";
      if (waveEmpty) {
        waveEmpty.hidden = false;
        waveEmpty.textContent = "Pilih berkas audio/video untuk melihat bentuk gelombang dan klik untuk melompat posisi waktu.";
      }
      drawWaveform(0);
    }

    async function setWaveformSource(fileOrBlob, opts) {
      opts = opts || {};
      if (!waveCanvas) return;
      if (!fileOrBlob && !opts.pcmLeft) { clearWaveform(); return; }

      var label = opts.name || (fileOrBlob && fileOrBlob.name) || "Audio aktif";
      if (waveTitle) waveTitle.textContent = label;
      if (Number.isFinite(opts.durationSec) && opts.durationSec > 0) {
        waveDurationSec = opts.durationSec;
        if (waveTime) waveTime.textContent = "00:00 / " + fmtSec(waveDurationSec);
      }

      /* Fast path: reuse PCM already decoded by openFile() — zero duplicate decode & zero extra RAM. */
      if (opts.pcmLeft && opts.pcmLeft.length) {
        if (lastWaveFile === fileOrBlob && lastWaveUsedPcm && wavePeaks) return;
        waveDecodeToken += 1;
        lastWaveFile = fileOrBlob || null;
        lastWaveUsedPcm = true;
        wavePeaks = extractPeaksFromFloat32(opts.pcmLeft, 96);
        if (waveEmpty) waveEmpty.hidden = true;
        drawWaveform(0);
        return;
      }

      /* Deduplicate: skip redundant decodeAudioData if same File object is already decoded/decoding. */
      if (fileOrBlob && lastWaveFile === fileOrBlob) return;
      lastWaveFile = fileOrBlob;
      lastWaveUsedPcm = false;

      var maxDecodeBytes = isMobileDevice() ? (24 * 1024 * 1024) : (48 * 1024 * 1024);
      if (fileOrBlob && fileOrBlob.size > maxDecodeBytes) {
        waveDecodeToken += 1;
        wavePeaks = null;
        if (waveEmpty) {
          waveEmpty.hidden = false;
          waveEmpty.textContent = "Berkas besar (" + fmtBytes(fileOrBlob.size) + ") — pratinjau waveform dilewati untuk menjaga RAM perangkat. Pemrosesan & seek tetap aktif.";
        }
        drawWaveform(0);
        return;
      }

      var token = ++waveDecodeToken;
      if (waveEmpty) {
        waveEmpty.hidden = false;
        waveEmpty.textContent = "Menganalisis bentuk gelombang audio…";
      }
      var AudioCtx = root.AudioContext || root.webkitAudioContext;
      if (!AudioCtx) {
        if (waveEmpty) waveEmpty.textContent = "Browser tidak mendukung Web Audio API untuk pratinjau waveform.";
        return;
      }
      var ctx = null;
      try {
        var buf = await fileOrBlob.arrayBuffer();
        if (token !== waveDecodeToken) return;
        ctx = new AudioCtx();
        var decoded = await ctx.decodeAudioData(buf);
        if (token !== waveDecodeToken) return;
        waveDurationSec = decoded.duration || waveDurationSec;
        wavePeaks = extractPeaksFromFloat32(decoded.getChannelData(0), 96);
        if (waveEmpty) waveEmpty.hidden = true;
        if (waveTime && waveDurationSec > 0) waveTime.textContent = "00:00 / " + fmtSec(waveDurationSec);
        drawWaveform(0);
      } catch (e) {
        if (token === waveDecodeToken) {
          wavePeaks = null;
          if (waveEmpty) {
            waveEmpty.hidden = false;
            waveEmpty.textContent = "Codec audio tidak dapat didekode untuk waveform di browser ini. Pemutaran & pemrosesan tetap berjalan normal.";
          }
          drawWaveform(0);
        }
      } finally {
        if (ctx && ctx.state !== "closed") { try { ctx.close(); } catch (e2) {} }
      }
    }

    function syncPlayerWave() {
      var info = getTimelineInfo();
      var dur = info.totalSec || waveDurationSec || 0;
      var cur = Math.max(0, info.currentAbs || 0);
      if (waveTime && dur > 0) waveTime.textContent = fmtSec(cur) + " / " + fmtSec(dur);
      drawWaveform(dur > 0 ? cur / dur : 0);
    }

    if (playerEl) {
      playerEl.addEventListener("timeupdate", syncPlayerWave);
      playerEl.addEventListener("loadedmetadata", syncPlayerWave);
      playerEl.addEventListener("seeked", syncPlayerWave);
      playerEl.addEventListener("play", syncPlayerWave);
      playerEl.addEventListener("pause", syncPlayerWave);
    }
    if (waveCanvas) {
      waveCanvas.addEventListener("click", function (ev) {
        var info = getTimelineInfo();
        var dur = info.totalSec || waveDurationSec || 0;
        if (!(dur > 0)) return;
        var rect = waveCanvas.getBoundingClientRect();
        if (!(rect.width > 0)) return;
        var ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        var targetAbs = ratio * dur;
        var host = root.VPStudioHost;
        if (host && typeof host.seekToAbsolute === "function") {
          host.seekToAbsolute(targetAbs);
        } else if (playerEl && Number.isFinite(playerEl.duration) && playerEl.duration > 0) {
          playerEl.currentTime = Math.min(playerEl.duration, targetAbs);
        }
        if (waveTime) waveTime.textContent = fmtSec(targetAbs) + " / " + fmtSec(dur);
        drawWaveform(ratio);
      });
      root.addEventListener("resize", syncPlayerWave);
      drawWaveform(0);
    }

    /* ---------- 6. Media Library / File Manager Workspace (#libraryView) ---------- */
    var libFilter = "all";
    var libViewMode = "grid";
    var libItemsEl = $("libItems");
    var libCountEl = $("libCountBadge");
    var libStorageText = $("libStorageText");
    var libStorageBar = $("libStorageBar");
    var libCleanMsg = $("libCleanMsg");

    function readHistoryItems() {
      try {
        var raw = root.localStorage && root.localStorage.getItem("videoplayer-v10-history");
        var arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
      } catch (e) { return []; }
    }

    function collectLibraryEntries() {
      var entries = [];
      var resultRows = doc.querySelectorAll("#list > li.result-list-item");
      Array.prototype.forEach.call(resultRows, function (li, idx) {
        var title = (li.querySelector(".result-item-title") || {}).textContent || ("Hasil Vokal #" + (idx + 1));
        var meta = (li.querySelector(".result-item-meta") || {}).textContent || "";
        var playBtn = li.querySelector(".track-actions button:first-child");
        var dlBtn = li.querySelector(".track-actions button:nth-child(2)");
        entries.push({
          category: "session",
          badge: "Hasil Vokal",
          title: title.trim(),
          meta: meta.trim(),
          onPlay: playBtn ? function () { openResultsPanel({ scroll: true, panel: "result" }); playBtn.click(); } : null,
          onDownload: dlBtn ? function () { dlBtn.click(); } : null
        });
      });

      var batchRows = doc.querySelectorAll("#batchList .batch-item");
      Array.prototype.forEach.call(batchRows, function (row, idx) {
        var spans = row.querySelectorAll("span");
        var name = spans[0] ? spans[0].textContent.trim() : ("Antrean #" + (idx + 1));
        var size = spans[1] ? spans[1].textContent.trim() : "";
        entries.push({
          category: "batch",
          badge: "Batch",
          title: name,
          meta: size ? ("Ukuran: " + size) : "Dalam antrean batch",
          onOpen: function () {
            switchWorkspace("vocal", true);
            setMobilePane("stage");
            var tab = $("srcTabBatch");
            if (tab) tab.click();
          }
        });
      });

      readHistoryItems().forEach(function (h) {
        var metaParts = [];
        if (h.model) metaParts.push(h.model);
        if (h.audioSec) metaParts.push("Durasi " + fmtSec(h.audioSec));
        if (h.wallMs) metaParts.push("Proses " + (h.wallMs / 1000).toFixed(1) + " dtk");
        if (h.req) metaParts.push(h.req + " thread");
        if (h.ts) {
          try { metaParts.push(new Date(h.ts).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })); } catch (e) {}
        }
        entries.push({
          category: "history",
          badge: h.ok === "ok" ? "Riwayat · Selesai" : "Riwayat",
          title: h.name || "Berkas audio",
          meta: metaParts.join(" · ")
        });
      });

      return entries;
    }

    async function refreshLibStorage() {
      if (!libStorageText) return;
      var nav = root.navigator;
      if (!nav || !nav.storage || typeof nav.storage.estimate !== "function") {
        libStorageText.textContent = "Browser tidak melaporkan kuota penyimpanan lokal.";
        return;
      }
      try {
        var est = await nav.storage.estimate();
        var used = Number(est && est.usage) || 0;
        var quota = Number(est && est.quota) || 0;
        var pct = quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : 0;
        var persisted = null;
        try { if (typeof nav.storage.persisted === "function") persisted = await nav.storage.persisted(); } catch (e) {}
        libStorageText.textContent = "Terpakai " + fmtBytes(used) + (quota > 0 ? " dari " + fmtBytes(quota) + " (" + pct + "%)" : "")
          + (persisted === true ? " · Penyimpanan persisten aktif." : " · Mode sementara (aktifkan persisten agar browser tidak membersihkan cache otomatis).");
        if (libStorageBar) libStorageBar.style.width = pct + "%";
      } catch (e) {
        libStorageText.textContent = "Gagal memeriksa kuota penyimpanan perangkat.";
      }
    }

    function renderLibrary() {
      if (!libItemsEl) return;
      refreshLibStorage();
      var all = collectLibraryEntries();
      var filtered = libFilter === "all" ? all : all.filter(function (x) { return x.category === libFilter; });
      if (libCountEl) libCountEl.textContent = filtered.length + " item";
      libItemsEl.setAttribute("data-view", libViewMode);

      if (!filtered.length) {
        libItemsEl.innerHTML = '<div class="lib-empty">Belum ada media pada kategori ini. Pilih berkas di Vocal Studio atau jalankan pemrosesan untuk mengisi Media Library.</div>';
        return;
      }
      libItemsEl.replaceChildren();
      filtered.forEach(function (item) {
        var card = doc.createElement("article");
        card.className = "lib-card";
        var top = doc.createElement("div");
        top.className = "lib-card-top";
        var badge = doc.createElement("span");
        badge.className = "badge";
        badge.textContent = item.badge;
        top.appendChild(badge);
        card.appendChild(top);

        var title = doc.createElement("div");
        title.className = "lib-card-title";
        title.textContent = item.title;
        card.appendChild(title);

        if (item.meta) {
          var meta = doc.createElement("div");
          meta.className = "lib-card-meta";
          meta.textContent = item.meta;
          card.appendChild(meta);
        }

        if (item.onPlay || item.onDownload || item.onOpen) {
          var act = doc.createElement("div");
          act.className = "lib-card-actions";
          if (item.onPlay) {
            var pb = doc.createElement("button");
            pb.type = "button"; pb.textContent = "Putar";
            pb.addEventListener("click", item.onPlay);
            act.appendChild(pb);
          }
          if (item.onDownload) {
            var db = doc.createElement("button");
            db.type = "button"; db.className = "ghost"; db.textContent = "Unduh";
            db.addEventListener("click", item.onDownload);
            act.appendChild(db);
          }
          if (item.onOpen) {
            var ob = doc.createElement("button");
            ob.type = "button"; ob.className = "ghost"; ob.textContent = "Buka Antrean";
            ob.addEventListener("click", item.onOpen);
            act.appendChild(ob);
          }
          card.appendChild(act);
        }
        libItemsEl.appendChild(card);
      });
    }

    Array.prototype.forEach.call(doc.querySelectorAll("[data-lib-filter]"), function (b) {
      b.addEventListener("click", function () {
        libFilter = b.getAttribute("data-lib-filter") || "all";
        Array.prototype.forEach.call(doc.querySelectorAll("[data-lib-filter]"), function (x) {
          x.setAttribute("aria-pressed", String(x === b));
        });
        renderLibrary();
      });
    });

    Array.prototype.forEach.call(doc.querySelectorAll("[data-lib-view]"), function (b) {
      b.addEventListener("click", function () {
        libViewMode = b.getAttribute("data-lib-view") || "grid";
        Array.prototype.forEach.call(doc.querySelectorAll("[data-lib-view]"), function (x) {
          x.setAttribute("aria-pressed", String(x === b));
        });
        renderLibrary();
      });
    });

    var libPersistBtn = $("libPersistBtn");
    if (libPersistBtn) {
      libPersistBtn.addEventListener("click", function () {
        var orig = $("storagePersist");
        if (orig) orig.click();
        setTimeout(refreshLibStorage, 400);
      });
    }
    var libExportHistBtn = $("libExportHistBtn");
    if (libExportHistBtn) {
      libExportHistBtn.addEventListener("click", function () {
        var orig = $("historyExport");
        if (orig) orig.click();
      });
    }
    var libCleanTempBtn = $("libCleanTempBtn");
    if (libCleanTempBtn) {
      libCleanTempBtn.addEventListener("click", function () {
        var dropBtn = $("drop");
        if (dropBtn && !dropBtn.disabled) dropBtn.click();
        if (libCleanMsg) {
          libCleanMsg.textContent = "Sesi model & buffer sementara dibersihkan. Riwayat dan hasil unduhan tetap dipertahankan.";
        }
        refreshLibStorage();
      });
    }
    var libClearModelBtn = $("libClearModelBtn");
    if (libClearModelBtn) {
      libClearModelBtn.addEventListener("click", function () {
        var setBtn = $("navSettings");
        if (setBtn) setBtn.click();
        var clearBtn = $("storageClear");
        if (clearBtn) setTimeout(function () { clearBtn.scrollIntoView({ behavior: "smooth", block: "center" }); }, 120);
      });
    }

    /* ---------- 7. Sync Engine Status in Sidebar ---------- */
    function syncEngineSidebar() {
      var el = $("sidebarEngineVal");
      if (!el) return;
      var coi = root.crossOriginIsolated ? "COI Aktif" : "COI Nonaktif";
      var gpu = root.navigator && root.navigator.gpu ? "WebGPU Tersedia" : "CPU WASM";
      el.textContent = gpu + " · " + coi;
    }
    syncEngineSidebar();

    /* ---------- 8. Public Studio API ---------- */
    root.VPStudio = {
      openResultsPanel: openResultsPanel,
      setWaveformSource: setWaveformSource,
      clearWaveform: clearWaveform,
      setMobilePane: setMobilePane,
      switchWorkspace: switchWorkspace,
      extractPeaksFromFloat32: extractPeaksFromFloat32
    };

    /* ---------- 9. Hash Routing on Initial Load & Hashchange ---------- */
    function applyHashRoute() {
      var h = String(root.location && root.location.hash || "").toLowerCase();
      if (h === "#translator") switchWorkspace("translator", false);
      else if (h === "#library") switchWorkspace("library", false);
      else switchWorkspace("vocal", false);
    }
    applyHashRoute();
    root.addEventListener("hashchange", applyHashRoute);
  }

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})(typeof self !== "undefined" ? self : this);

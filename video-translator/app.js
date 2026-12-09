/* Video Translator v3.0.0 (VideoPlayer v12.0.0)
 * NLE Subtitle & Video Studio: Theater Preview + Interactive Subtitle Timeline + Tabbed Inspector.
 * Local Whisper -> English -> Indonesian subtitle workflow.
 */
(function (global) {
  "use strict";

  var ASR_MODEL = "onnx-community/whisper-base";
  var TRANSLATION_MODEL = "Xenova/opus-mt-en-id";
  var TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";
  var SAMPLE_RATE = 16000;
  var SEGMENT_SECONDS = 24;
  var VIDEO_EXT_RE = /\.(mp4|mov|m4v|webm|mkv|3gp|ogv)$/i;
  var AUDIO_EXT_RE = /\.(m4a|mp3|wav|aac|ogg|opus|flac|weba)$/i;
  var uid = 0;

  function byId(root, id) { return root.querySelector("#" + id); }
  function fmtTime(value) {
    value = Math.max(0, Number(value) || 0);
    var h = Math.floor(value / 3600), m = Math.floor((value % 3600) / 60), s = Math.floor(value % 60), ms = Math.floor((value % 1) * 1000);
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0") + "," + String(ms).padStart(3, "0");
  }
  function secondsLabel(value) {
    var n = Math.max(0, Number(value) || 0);
    return String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(Math.floor(n % 60)).padStart(2, "0");
  }
  function safeFileName(name) {
    return String(name || "video").replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "-").slice(0, 80) || "video";
  }
  function humanBytes(bytes) {
    if (!Number.isFinite(bytes)) return "—";
    var unit = ["B", "KB", "MB", "GB"], i = 0, n = bytes;
    while (n >= 1024 && i < unit.length - 1) { n /= 1024; i++; }
    return (i ? n.toFixed(1) : String(n)) + " " + unit[i];
  }
  function escapeVtt(text) { return String(text || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function timeInputSeconds(value) { var n = Number(value); return Number.isFinite(n) ? Math.max(0, n) : 0; }
  function detectMediaKind(file) {
    if (!file) return "";
    var type = String(file.type || "");
    if (/^video\//i.test(type)) return "video";
    if (/^audio\//i.test(type)) return "audio";
    var name = String(file.name || "");
    if (VIDEO_EXT_RE.test(name)) return "video";
    if (AUDIO_EXT_RE.test(name)) return "audio";
    return "";
  }

  function mount(root) {
    if (!root || root.dataset.vtMounted === "1") return;
    root.dataset.vtMounted = "1";
    root.innerHTML = [
      '<span id="vtHeading" class="sr-only">Video Translator Studio</span>',
      '<div class="vt-nle-grid">',
      '  <div class="vt-stage-col">',
      '    <section class="vt-monitor-card" aria-label="Monitor Video Translator">',
      '      <div class="vt-monitor-bar">',
      '        <div class="vt-monitor-bar-left"><span class="vt-kicker">Monitor</span><span class="vt-file-meta" id="vtFileInfo">Belum ada berkas dipilih</span></div>',
      '        <button class="vt-btn ghost" id="vtChooseFileTop" type="button" style="min-height:36px;padding:6px 11px;font-size:.78rem">Pilih Video / Audio</button>',
      '      </div>',
      '      <input class="vt-file-input" id="vtFileInput" type="file" accept="video/*,audio/*,.mp4,.mov,.m4v,.webm,.mkv,.m4a,.mp3,.wav,.aac,.flac">',
      '      <div class="vt-drop" id="vtDrop">',
      '        <strong>Masukkan video atau audio untuk diterjemahkan</strong>',
      '        <span class="vt-muted">Whisper multilingual mendeteksi bahasa &amp; menerjemahkan subtitle ke Bahasa Indonesia secara lokal.</span>',
      '        <button class="vt-btn" id="vtChooseFile" type="button">Pilih video / audio</button>',
      '      </div>',
      '      <div class="vt-media-wrap" id="vtMediaWrap" hidden></div>',
      '    </section>',

      '    <section class="vt-timeline-card" aria-label="Timeline Subtitle">',
      '      <div class="vt-timeline-head">',
      '        <div style="display:flex;align-items:center;gap:8px"><span class="vt-kicker">Timeline</span><span class="vt-muted" id="vtCueCount">0 baris subtitle</span></div>',
      '        <span class="vt-timeline-time" id="vtTimelineTime">00:00 / 00:00</span>',
      '      </div>',
      '      <div class="vt-timeline-track" id="vtTimelineTrack" role="slider" tabindex="0" aria-label="Timeline posisi subtitle" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">',
      '        <div class="vt-timeline-playhead" id="vtTimelinePlayhead"></div>',
      '        <div class="vt-timeline-empty" id="vtTimelineEmpty">Baris subtitle akan tampil di timeline dan dapat diklik untuk melompat waktu.</div>',
      '      </div>',
      '    </section>',

      '    <section class="vt-card" aria-label="Kontrol Proses Terjemahan">',
      '      <div class="vt-transport-row">',
      '        <button class="vt-btn" id="vtStart" type="button" disabled>Mulai terjemahkan</button>',
      '        <button class="vt-btn ghost" id="vtPause" type="button" disabled>Jeda</button>',
      '        <button class="vt-btn danger" id="vtStop" type="button" disabled>Hentikan</button>',
      '        <label class="vt-speed-inline" for="vtProcessingSpeed">Kecepatan',
      '          <select id="vtProcessingSpeed" class="vt-select"><option value="1">1×</option><option value="1.25">1,25×</option><option value="1.5" selected>1,5×</option><option value="1.75">1,75×</option><option value="2">2×</option></select>',
      '        </label>',
      '      </div>',
      '      <div class="vt-progress" aria-hidden="true"><span id="vtJobProgress"></span></div>',
      '      <p class="vt-status" id="vtJobStatus" role="status" aria-live="polite">Pilih berkas dan siapkan model terlebih dahulu.</p>',
      '    </section>',
      '  </div>',

      '  <aside class="vt-inspector-col" aria-label="Inspektor Video Translator">',
      '    <div class="vt-insp-tabs" id="vtInspTabs" role="tablist" aria-label="Panel Video Translator">',
      '      <button type="button" class="vt-insp-tab" role="tab" aria-selected="true" data-vt-tab="editor">Editor</button>',
      '      <button type="button" class="vt-insp-tab" role="tab" aria-selected="false" data-vt-tab="model">Model &amp; GPU</button>',
      '      <button type="button" class="vt-insp-tab" role="tab" aria-selected="false" data-vt-tab="export">Ekspor</button>',
      '    </div>',

      '    <div class="vt-insp-pane" id="vtPaneEditor" role="tabpanel">',
      '      <div class="vt-editor-toolbar">',
      '        <button class="vt-btn ghost" id="vtAddSub" type="button">+ Tambah baris</button>',
      '        <button class="vt-btn ghost" id="vtSplitSub" type="button">Bagi pilihan</button>',
      '        <button class="vt-btn ghost" id="vtMergeSub" type="button">Gabung pilihan</button>',
      '        <button class="vt-btn danger" id="vtDeleteSub" type="button">Hapus pilihan</button>',
      '      </div>',
      '      <div class="vt-sub-list" id="vtSubList"><div class="vt-empty">Belum ada subtitle. Jalankan terjemahan atau klik + Tambah baris.</div></div>',
      '    </div>',

      '    <div class="vt-insp-pane" id="vtPaneModel" role="tabpanel" hidden>',
      '      <div class="vt-model-grid">',
      '        <div class="vt-model"><strong>Whisper Base multilingual</strong><span class="vt-muted">Deteksi bahasa &amp; transkripsi/terjemahan ke Inggris</span><span class="vt-model-state" id="vtAsrState">Belum dimuat</span></div>',
      '        <div class="vt-model"><strong>OPUS-MT English → Indonesian</strong><span class="vt-muted">Terjemahan teks lokal ke Bahasa Indonesia</span><span class="vt-model-state" id="vtMtState">Belum dimuat</span></div>',
      '      </div>',
      '      <label class="vt-speed-control" for="vtComputeBackend">Mesin pengenalan suara',
      '        <select id="vtComputeBackend" class="vt-select"><option value="webgpu-hybrid" selected>GPU hemat memori · FP16 GPU + Q8 CPU</option><option value="webgpu-fp16">GPU FP16 penuh</option><option value="webgpu-fp32">GPU FP32 penuh (paling berat)</option><option value="wasm">CPU stabil · WASM Q8</option></select>',
      '      </label>',
      '      <div class="vt-rowline"><button class="vt-btn" id="vtLoadModels" type="button">Unduh / siapkan model</button><button class="vt-btn ghost" id="vtReleaseModels" type="button" disabled>Lepas RAM</button></div>',
      '      <div class="vt-progress" aria-hidden="true"><span id="vtModelProgress"></span></div>',
      '      <p class="vt-status" id="vtModelStatus" role="status" aria-live="polite">Unduhan model pertama butuh internet lalu tersimpan di cache browser. Bila GPU gagal, otomatis beralih ke CPU Q8.</p>',
      '    </div>',

      '    <div class="vt-insp-pane" id="vtPaneExport" role="tabpanel" hidden>',
      '      <p class="vt-muted">Ekspor file subtitle (.srt / .vtt) atau rekam video bersubtitle secara lokal di perangkat.</p>',
      '      <div class="vt-rowline">',
      '        <button class="vt-btn ghost" id="vtExportSrt" type="button" disabled>Ekspor SRT</button>',
      '        <button class="vt-btn ghost" id="vtExportVtt" type="button" disabled>Ekspor VTT</button>',
      '      </div>',
      '      <div class="vt-rowline">',
      '        <button class="vt-btn" id="vtExportMp4" type="button" disabled style="width:100%">Ekspor Video + Subtitle</button>',
      '        <button class="vt-btn danger" id="vtCancelExport" type="button" hidden style="width:100%">Batalkan Ekspor</button>',
      '      </div>',
      '      <p class="vt-status" id="vtExportStatus" role="status" aria-live="polite">Memakai MediaRecorder browser (MP4 jika didukung, atau WebM fallback). Audio sumber dipertahankan.</p>',
      '      <p class="vt-footnote">Media tidak dikirim ke server. Tetap buka halaman selama proses atau ekspor berlangsung.</p>',
      '    </div>',
      '  </aside>',
      '</div>'
    ].join("");

    /* Inspector Tabs */
    var inspTabs = root.querySelectorAll("#vtInspTabs [data-vt-tab]");
    var inspPanes = {
      editor: byId(root, "vtPaneEditor"),
      model: byId(root, "vtPaneModel"),
      export: byId(root, "vtPaneExport")
    };
    function setInspTab(key) {
      Array.prototype.forEach.call(inspTabs, function (b) {
        b.setAttribute("aria-selected", String(b.getAttribute("data-vt-tab") === key));
      });
      Object.keys(inspPanes).forEach(function (k) {
        if (inspPanes[k]) inspPanes[k].hidden = k !== key;
      });
    }
    Array.prototype.forEach.call(inspTabs, function (b) {
      b.addEventListener("click", function () { setInspTab(b.getAttribute("data-vt-tab")); });
    });

    var state = {
      file: null, objectUrl: "", media: null, processorMedia: null, mediaKind: "", subtitles: [],
      transformer: null, asr: null, translator: null, modelPromise: null,
      processAudioContext: null, processSource: null, processProcessor: null, processGain: null,
      exportAudioContext: null, exportSource: null, exportMonitorGain: null, streamDestination: null,
      captureEnabled: false, pendingSamples: [], pendingCount: 0, segmentStart: 0,
      segmentBusy: false, isTranscribing: false, isPaused: false, pauseRequested: false,
      cancelled: false, mediaEnded: false, completedThrough: 0, activeRate: 1.5,
      expectedPauseEvents: 0, asrBackend: "wasm", asrProfile: "wasm", gpuSegmentsSinceRecycle: 0,
      exportRecorder: null, exportChunks: [], exportCanvasFrame: 0, exporting: false,
      exportCancelled: false, jobToken: 0, lastError: ""
    };

    var input = byId(root, "vtFileInput"), drop = byId(root, "vtDrop"), mediaWrap = byId(root, "vtMediaWrap"), subList = byId(root, "vtSubList");
    var timelineTrack = byId(root, "vtTimelineTrack"), timelinePlayhead = byId(root, "vtTimelinePlayhead");
    var timelineEmpty = byId(root, "vtTimelineEmpty"), timelineTime = byId(root, "vtTimelineTime"), cueCount = byId(root, "vtCueCount");

    function status(id, message, kind) {
      var el = byId(root, id); if (!el) return;
      el.textContent = message || "";
      if (kind) el.dataset.kind = kind; else delete el.dataset.kind;
    }
    function progress(id, value) {
      var el = byId(root, id); if (el) el.style.width = Math.max(0, Math.min(100, Number(value) || 0)) + "%";
    }
    function setJobButtons() {
      var start = byId(root, "vtStart"), pause = byId(root, "vtPause"), stop = byId(root, "vtStop");
      var cancelExportBtn = byId(root, "vtCancelExport"), releaseBtn = byId(root, "vtReleaseModels");
      start.textContent = state.isTranscribing ? "Lanjutkan" : "Mulai terjemahkan";
      var mediaDuration = state.processorMedia && Number(state.processorMedia.duration);
      var fullyProcessed = mediaDuration > 0 && state.completedThrough >= mediaDuration - 0.25;
      start.disabled = !state.file || !state.asr || !state.translator || state.exporting || (!state.isTranscribing && fullyProcessed) || (state.isTranscribing && (!state.isPaused || state.segmentBusy));
      pause.disabled = !state.isTranscribing || state.isPaused || state.exporting;
      stop.disabled = !state.isTranscribing || state.exporting;
      byId(root, "vtExportSrt").disabled = !state.subtitles.length || state.isTranscribing || state.exporting;
      byId(root, "vtExportVtt").disabled = !state.subtitles.length || state.isTranscribing || state.exporting;
      byId(root, "vtExportMp4").disabled = !state.subtitles.length || state.mediaKind !== "video" || state.isTranscribing || state.exporting;
      if (cancelExportBtn) { cancelExportBtn.hidden = !state.exporting; cancelExportBtn.disabled = !state.exporting; }
      byId(root, "vtLoadModels").disabled = !!state.modelPromise || state.exporting || state.isTranscribing;
      if (releaseBtn) releaseBtn.disabled = (!state.asr && !state.translator) || !!state.modelPromise || state.isTranscribing || state.exporting;
      byId(root, "vtProcessingSpeed").disabled = state.isTranscribing || state.exporting;
      byId(root, "vtComputeBackend").disabled = !!state.asr || !!state.modelPromise || state.isTranscribing || state.exporting;
    }

    function timelineDuration() {
      var d = state.media && Number.isFinite(state.media.duration) && state.media.duration > 0 ? state.media.duration : 0;
      if (!d && state.subtitles.length) {
        d = Math.max.apply(null, state.subtitles.map(function (x) { return x.end || 0; }));
      }
      return Math.max(1, d || 1);
    }

    function renderTimeline() {
      if (!timelineTrack) return;
      Array.prototype.forEach.call(timelineTrack.querySelectorAll(".vt-timeline-cue"), function (n) { n.remove(); });
      if (cueCount) cueCount.textContent = state.subtitles.length + " baris subtitle";
      if (timelineEmpty) timelineEmpty.hidden = state.subtitles.length > 0;
      if (!state.subtitles.length) return;
      var dur = timelineDuration();
      var curT = state.media ? (Number(state.media.currentTime) || 0) : 0;
      state.subtitles.forEach(function (item) {
        var block = document.createElement("button");
        block.type = "button";
        block.className = "vt-timeline-cue";
        if (curT >= item.start && curT <= item.end) block.classList.add("is-current");
        block.dataset.cueId = String(item.id);
        var leftPct = Math.max(0, Math.min(99, (item.start / dur) * 100));
        var widthPct = Math.max(1.2, Math.min(100 - leftPct, ((item.end - item.start) / dur) * 100));
        block.style.left = leftPct.toFixed(2) + "%";
        block.style.width = widthPct.toFixed(2) + "%";
        block.title = secondsLabel(item.start) + "–" + secondsLabel(item.end) + " · " + item.text;
        block.textContent = item.text;
        block.addEventListener("click", function (ev) {
          ev.stopPropagation();
          if (state.media) { state.media.currentTime = item.start; updateOverlay(); }
          setInspTab("editor");
          var row = subList.querySelector('.vt-sub-item[data-id="' + item.id + '"]');
          if (row && row.scrollIntoView) row.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
        timelineTrack.appendChild(block);
      });
    }

    function updateOverlay() {
      var t = state.media ? (Number(state.media.currentTime) || 0) : 0;
      var dur = state.media && Number.isFinite(state.media.duration) ? state.media.duration : 0;
      if (timelineTime) timelineTime.textContent = secondsLabel(t) + " / " + secondsLabel(dur);
      if (timelinePlayhead) {
        var pct = dur > 0 ? Math.max(0, Math.min(100, (t / dur) * 100)) : 0;
        timelinePlayhead.style.left = pct.toFixed(2) + "%";
        if (timelineTrack) timelineTrack.setAttribute("aria-valuenow", String(Math.round(pct)));
      }
      var current = state.subtitles.find(function (item) { return t >= item.start && t <= item.end; });
      if (state.media && state.mediaKind === "video") {
        var overlay = byId(root, "vtOverlayText");
        if (overlay) {
          var span = overlay.firstElementChild;
          var text = current ? String(current.text || "").trim() : "";
          if (span) span.textContent = text; else overlay.textContent = text;
          overlay.hidden = !text;
        }
      }
      var curId = current ? String(current.id) : "";
      Array.prototype.forEach.call(subList.querySelectorAll(".vt-sub-item"), function (row) {
        row.classList.toggle("is-active-cue", row.dataset.id === curId);
      });
      if (timelineTrack) {
        Array.prototype.forEach.call(timelineTrack.querySelectorAll(".vt-timeline-cue"), function (c) {
          c.classList.toggle("is-current", c.dataset.cueId === curId);
        });
      }
    }

    if (timelineTrack) {
      timelineTrack.addEventListener("click", function (ev) {
        if (!state.media || !Number.isFinite(state.media.duration) || state.media.duration <= 0) return;
        var rect = timelineTrack.getBoundingClientRect();
        var ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        state.media.currentTime = ratio * state.media.duration;
        updateOverlay();
      });
    }

    function renderSubtitles() {
      if (!state.subtitles.length) {
        subList.innerHTML = '<div class="vt-empty">Belum ada subtitle. Jalankan terjemahan atau klik + Tambah baris.</div>';
      } else {
        subList.innerHTML = state.subtitles.map(function (item, idx) {
          return '<article class="vt-sub-item" data-id="' + item.id + '">' +
            '<div class="vt-sub-head"><input type="checkbox" class="vt-sub-select" aria-label="Pilih subtitle ' + (idx + 1) + '">' +
            '<strong>Baris ' + (idx + 1) + '</strong><button type="button" class="vt-btn ghost vt-jump" data-action="jump">Lompat</button></div>' +
            '<div class="vt-sub-times"><label>Mulai (dtk)<input class="vt-start" type="number" min="0" step="0.1" value="' + item.start.toFixed(1) + '"></label>' +
            '<label>Selesai (dtk)<input class="vt-end" type="number" min="0" step="0.1" value="' + item.end.toFixed(1) + '"></label></div>' +
            '<div class="vt-sub-text"><label>Teks<textarea class="vt-text" rows="2" spellcheck="true"></textarea></label></div></article>';
        }).join("");
        Array.prototype.forEach.call(subList.querySelectorAll(".vt-sub-item"), function (row) {
          var item = state.subtitles.find(function (entry) { return String(entry.id) === row.dataset.id; });
          if (item) row.querySelector(".vt-text").value = item.text;
        });
      }
      renderTimeline();
      updateOverlay();
      setJobButtons();
    }

    function clearProcessGraph() {
      state.captureEnabled = false;
      if (state.processProcessor) { try { state.processProcessor.disconnect(); } catch (e) {} state.processProcessor.onaudioprocess = null; }
      if (state.processSource) { try { state.processSource.disconnect(); } catch (e) {} }
      if (state.processGain) { try { state.processGain.disconnect(); } catch (e) {} }
      if (state.processAudioContext && state.processAudioContext.state !== "closed") { try { state.processAudioContext.close(); } catch (e) {} }
      state.processAudioContext = state.processSource = state.processProcessor = state.processGain = null;
    }
    function clearExportGraph() {
      if (state.exportSource) { try { state.exportSource.disconnect(); } catch (e) {} }
      if (state.exportMonitorGain) { try { state.exportMonitorGain.disconnect(); } catch (e) {} }
      if (state.exportAudioContext && state.exportAudioContext.state !== "closed") { try { state.exportAudioContext.close(); } catch (e) {} }
      state.exportAudioContext = state.exportSource = state.exportMonitorGain = state.streamDestination = null;
    }
    function clearCurrentFile() {
      state.jobToken += 1; state.cancelled = true; state.captureEnabled = false;
      state.isTranscribing = false; state.isPaused = false; state.pauseRequested = false; state.segmentBusy = false;
      state.pendingSamples = []; state.pendingCount = 0; state.completedThrough = 0; state.lastError = ""; state.expectedPauseEvents = 0;
      if (state.media) { try { state.media.pause(); state.media.removeAttribute("src"); state.media.load(); } catch (e) {} }
      if (state.processorMedia) {
        try { state.processorMedia.pause(); state.processorMedia.removeAttribute("src"); state.processorMedia.load(); } catch (e) {}
        if (state.processorMedia.parentNode) state.processorMedia.parentNode.removeChild(state.processorMedia);
      }
      clearProcessGraph(); clearExportGraph();
      if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
      state.file = null; state.objectUrl = ""; state.media = null; state.processorMedia = null; state.mediaKind = ""; state.subtitles = [];
      mediaWrap.innerHTML = ""; mediaWrap.hidden = true;
      if (drop) drop.hidden = false;
      byId(root, "vtFileInfo").textContent = "Belum ada berkas dipilih";
      status("vtJobStatus", "Pilih berkas dan siapkan model terlebih dahulu."); progress("vtJobProgress", 0);
      renderSubtitles(); setJobButtons();
    }

    function pauseProcessorMedia() {
      var el = state.processorMedia;
      if (!el || el.paused) return;
      state.expectedPauseEvents += 1;
      try { el.pause(); } catch (e) { state.expectedPauseEvents = Math.max(0, state.expectedPauseEvents - 1); }
    }

    function createProcessorMedia(file, url, kind) {
      var el = document.createElement(kind === "video" ? "video" : "audio");
      el.className = "vt-process-media"; el.preload = "auto"; el.controls = false; el.src = url;
      if (kind === "video") el.playsInline = true;
      el.setAttribute("aria-hidden", "true");
      try { el.preservesPitch = true; el.webkitPreservesPitch = true; el.mozPreservesPitch = true; } catch (e) {}
      document.body.appendChild(el);
      el.addEventListener("error", function () {
        if (state.processorMedia === el) status("vtJobStatus", "Browser tidak dapat membaca trek audio dari file ini. Coba MP4/M4A atau format yang didukung perangkat.", "error");
      });
      el.addEventListener("pause", function () {
        if (state.processorMedia !== el) return;
        if (state.expectedPauseEvents > 0) { state.expectedPauseEvents -= 1; return; }
        if (!state.isTranscribing || state.cancelled || !state.captureEnabled || state.pauseRequested || state.segmentBusy || state.mediaEnded) return;
        state.captureEnabled = false; state.isPaused = true; state.pauseRequested = true;
        if (state.pendingCount > 0) processPendingSegment(false);
        else { status("vtJobStatus", "Audio internal dijeda browser. Tekan Lanjutkan untuk meneruskan dari titik tersimpan."); setJobButtons(); }
      });
      el.addEventListener("ended", function () {
        if (state.processorMedia === el && state.isTranscribing && !state.cancelled) {
          state.mediaEnded = true; state.captureEnabled = false; processPendingSegment(true);
        }
      });
      return el;
    }

    function selectFile(file) {
      if (!file) return;
      if (state.exporting || state.isTranscribing) { status("vtJobStatus", "Jeda atau hentikan proses sebelum mengganti berkas.", "error"); return; }
      var kind = detectMediaKind(file);
      if (!kind) { status("vtJobStatus", "Jenis berkas tidak dikenali sebagai audio atau video.", "error"); return; }
      clearCurrentFile();
      state.file = file; state.objectUrl = URL.createObjectURL(file);
      state.mediaKind = kind;
      var media = document.createElement(kind === "video" ? "video" : "audio");
      media.id = "vtMediaElement"; media.className = kind === "video" ? "vt-media" : "vt-audio";
      media.controls = true; media.preload = "metadata"; if (kind === "video") media.playsInline = true;
      media.src = state.objectUrl;
      media.addEventListener("timeupdate", updateOverlay); media.addEventListener("seeked", updateOverlay);
      media.addEventListener("loadedmetadata", function () {
        var duration = Number.isFinite(media.duration) ? secondsLabel(media.duration) : "durasi tidak terbaca";
        byId(root, "vtFileInfo").textContent = file.name + " · " + humanBytes(file.size) + " · " + duration;
        if (state.mediaKind === "video" && !byId(root, "vtOverlayText")) {
          var overlay = document.createElement("div");
          overlay.className = "vt-sub-overlay";
          overlay.id = "vtOverlayText";
          overlay.hidden = true;
          overlay.innerHTML = "<span></span>";
          mediaWrap.appendChild(overlay);
        }
        renderTimeline();
        updateOverlay();
        setJobButtons();
      });
      media.addEventListener("error", function () { status("vtJobStatus", "Browser tidak dapat memutar preview file ini. Coba format lain yang didukung Safari/Android.", "error"); });
      mediaWrap.appendChild(media); mediaWrap.hidden = false;
      if (drop) drop.hidden = true;
      state.media = media;
      state.processorMedia = createProcessorMedia(file, state.objectUrl, state.mediaKind);
      byId(root, "vtFileInfo").textContent = file.name + " · " + humanBytes(file.size) + " · membaca metadata…";
      status("vtJobStatus", "Berkas siap. Buka tab Model & GPU untuk menyiapkan model, lalu tekan Mulai terjemahkan."); setJobButtons();
    }

    input.addEventListener("change", function () { selectFile(input.files && input.files[0]); input.value = ""; });
    byId(root, "vtChooseFile").addEventListener("click", function () { input.click(); });
    byId(root, "vtChooseFileTop").addEventListener("click", function () { input.click(); });
    ["dragenter", "dragover"].forEach(function (name) { drop.addEventListener(name, function (event) { event.preventDefault(); drop.classList.add("is-over"); }); });
    ["dragleave", "drop"].forEach(function (name) { drop.addEventListener(name, function (event) { event.preventDefault(); drop.classList.remove("is-over"); }); });
    drop.addEventListener("drop", function (event) { var f = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]; selectFile(f); });

    function progressHandler(label) {
      return function (item) {
        if (!item) return;
        var p = Number(item.progress); if (Number.isFinite(p)) progress("vtModelProgress", p);
        var fileName = item.file ? String(item.file).split("/").pop() : "";
        var msg = label + (fileName ? ": " + fileName : "");
        if (Number.isFinite(p)) msg += " · " + Math.round(p) + "%";
        if (item.status) msg = label + ": " + item.status + (fileName ? " · " + fileName : "");
        status("vtModelStatus", msg);
      };
    }
    function isGpuProfile(profile) { return /^webgpu-/.test(String(profile || "")); }
    function profileLabel(profile) {
      if (profile === "webgpu-hybrid") return "GPU hemat memori · FP16 / Q8";
      if (profile === "webgpu-fp16") return "GPU FP16 penuh";
      if (profile === "webgpu-fp32") return "GPU FP32 penuh";
      if (profile === "wasm-fallback") return "CPU WASM Q8 · fallback GPU";
      return "CPU WASM Q8";
    }
    function recycleInterval(profile) {
      if (profile === "webgpu-fp32") return 1;
      if (profile === "webgpu-fp16") return 2;
      if (profile === "webgpu-hybrid") return 2;
      return 0;
    }
    function safeSessionOptions() {
      return { graphOptimizationLevel: "basic", executionMode: "sequential", enableCpuMemArena: false, enableMemPattern: false };
    }
    function whisperDeviceMap(e, d) { return { encoder_model: e, decoder_model_merged: d }; }
    function whisperDtypeMap(e, d) { return { encoder_model: e, decoder_model_merged: d }; }
    function asrOptionsFor(profile, label) {
      var cb = progressHandler(label || "Whisper");
      if (profile === "webgpu-hybrid") return { device: whisperDeviceMap("webgpu", "wasm"), dtype: whisperDtypeMap("fp16", "q8"), session_options: safeSessionOptions(), progress_callback: cb };
      if (profile === "webgpu-fp16") return { device: whisperDeviceMap("webgpu", "webgpu"), dtype: whisperDtypeMap("fp16", "fp16"), session_options: safeSessionOptions(), progress_callback: cb };
      if (profile === "webgpu-fp32") return { device: whisperDeviceMap("webgpu", "webgpu"), dtype: whisperDtypeMap("fp32", "fp32"), session_options: safeSessionOptions(), progress_callback: cb };
      return { dtype: "q8", device: "wasm", session_options: safeSessionOptions(), progress_callback: cb };
    }
    async function createAsrPipeline(profile, label) {
      return state.transformer.pipeline("automatic-speech-recognition", ASR_MODEL, asrOptionsFor(profile, label));
    }
    async function disposePipeline(pipe) {
      if (!pipe || typeof pipe.dispose !== "function") return false;
      await pipe.dispose(); return true;
    }
    function gpuRuntimeFailure(error) {
      var message = String(error && (error.message || error) || "").toLowerCase();
      return /webgpu|gpu|device.{0,18}(lost|destroy|invalid)|out of memory|allocation failed|invalid buffer|failed to call ortrun|failed to create.*session|mapasync/.test(message);
    }
    async function switchAsrToCpuFallback(reason) {
      var old = state.asr; state.asr = null;
      try { await disposePipeline(old); } catch (e) {}
      status("vtModelStatus", "GPU tidak stabil. Menyiapkan Whisper Base CPU Q8 dari cache…", "warning");
      state.asr = await createAsrPipeline("wasm", "Whisper CPU fallback");
      state.asrProfile = "wasm"; state.asrBackend = "wasm-fallback";
      byId(root, "vtComputeBackend").value = "wasm"; state.gpuSegmentsSinceRecycle = 0;
      byId(root, "vtAsrState").textContent = "Siap · CPU WASM Q8 (fallback)";
      var detail = reason ? " Penyebab: " + String(reason.message || reason).slice(0, 160) + "." : "";
      status("vtModelStatus", "Whisper beralih ke CPU WASM Q8." + detail, "warning");
      setJobButtons();
    }
    async function runAsrWithFallback(pcm) {
      try { return await state.asr(pcm, { task: "translate", return_timestamps: true, chunk_length_s: 30, stride_length_s: 4 }); }
      catch (error) {
        if (!isGpuProfile(state.asrBackend) || !gpuRuntimeFailure(error)) throw error;
        status("vtJobStatus", "Inferensi GPU gagal. Menyiapkan CPU Q8 dan mengulang segmen…", "warning");
        await switchAsrToCpuFallback(error);
        return await state.asr(pcm, { task: "translate", return_timestamps: true, chunk_length_s: 30, stride_length_s: 4 });
      }
    }
    async function recycleGpuAsrPipeline(token) {
      if (!isGpuProfile(state.asrBackend)) return;
      state.gpuSegmentsSinceRecycle += 1;
      var limit = recycleInterval(state.asrProfile);
      if (!limit || state.gpuSegmentsSinceRecycle < limit) return;
      var profile = state.asrProfile, old = state.asr; state.asr = null;
      status("vtJobStatus", "Menyegarkan sesi Whisper GPU untuk melepas buffer sementara…");
      try {
        var released = await disposePipeline(old);
        if (!released) throw new Error("Runtime tidak menyediakan dispose().");
        if (token !== state.jobToken || state.cancelled) return;
        state.asr = await createAsrPipeline(profile, "Whisper GPU · pemulihan memori");
        if (token !== state.jobToken || state.cancelled) { try { await disposePipeline(state.asr); } catch (e) {} state.asr = null; return; }
        state.gpuSegmentsSinceRecycle = 0;
        byId(root, "vtAsrState").textContent = "Siap · " + profileLabel(profile);
      } catch (error) {
        if (token !== state.jobToken || state.cancelled) return;
        await switchAsrToCpuFallback(error);
      }
    }
    async function releaseModels() {
      if (state.isTranscribing || state.exporting || state.modelPromise) return;
      var oldAsr = state.asr, oldMt = state.translator;
      state.asr = null; state.translator = null;
      state.asrBackend = "wasm"; state.asrProfile = "wasm"; state.gpuSegmentsSinceRecycle = 0;
      try { await disposePipeline(oldAsr); } catch (e) {}
      try { await disposePipeline(oldMt); } catch (e) {}
      byId(root, "vtAsrState").textContent = "Belum dimuat";
      byId(root, "vtMtState").textContent = "Belum dimuat";
      progress("vtModelProgress", 0);
      status("vtModelStatus", "Sesi model dilepas dari RAM/GPU. Berkas model tetap tersimpan di cache browser.");
      setJobButtons();
    }
    async function loadModels() {
      if (state.asr && state.translator) { status("vtModelStatus", "Model sudah siap di RAM/cache.", "success"); return; }
      if (state.modelPromise) return state.modelPromise;
      state.modelPromise = (async function () {
        try {
          status("vtModelStatus", "Memuat runtime AI lokal…"); progress("vtModelProgress", 1);
          if (!state.transformer) state.transformer = await import(TRANSFORMERS_URL);
          var env = state.transformer.env;
          if (env) {
            var cacheReady = false;
            if (global.caches && typeof global.caches.open === "function") {
              try {
                env.customCache = await global.caches.open("vp-video-translator-models-v1");
                env.useCustomCache = true; env.useBrowserCache = false; env.useFSCache = false; cacheReady = true;
              } catch (e) { env.useCustomCache = false; env.useBrowserCache = true; }
            }
            if (!cacheReady) env.useBrowserCache = true;
            if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
              var cores = Math.max(1, Number(global.navigator && global.navigator.hardwareConcurrency) || 2);
              env.backends.onnx.wasm.numThreads = global.crossOriginIsolated && cores >= 4 ? 2 : 1;
            }
          }
          if (typeof state.transformer.pipeline !== "function") throw new Error("Pipeline Transformers.js tidak tersedia.");
          var requestedProfile = byId(root, "vtComputeBackend").value;
          byId(root, "vtAsrState").textContent = "Mengunduh / memuat…";
          try {
            if (isGpuProfile(requestedProfile)) {
              if (!global.navigator || !global.navigator.gpu) throw new Error("WebGPU tidak tersedia di perangkat ini.");
              var adapter = await global.navigator.gpu.requestAdapter();
              if (!adapter) throw new Error("Adapter GPU tidak ditemukan.");
              if (requestedProfile !== "webgpu-fp32" && adapter.features && !adapter.features.has("shader-f16")) {
                throw new Error("GPU belum melaporkan dukungan shader-f16.");
              }
            }
            state.asr = await createAsrPipeline(requestedProfile, profileLabel(requestedProfile));
            state.asrProfile = requestedProfile; state.asrBackend = requestedProfile;
          } catch (asrError) {
            if (!isGpuProfile(requestedProfile)) throw asrError;
            status("vtModelStatus", "Persiapan GPU gagal. Beralih otomatis ke CPU WASM Q8…", "warning");
            byId(root, "vtComputeBackend").value = "wasm";
            state.asr = await createAsrPipeline("wasm", "Whisper CPU fallback");
            state.asrProfile = "wasm"; state.asrBackend = "wasm-fallback";
          }
          byId(root, "vtAsrState").textContent = "Siap · " + profileLabel(state.asrBackend);
          byId(root, "vtMtState").textContent = "Mengunduh / memuat…";
          state.translator = await state.transformer.pipeline("translation", TRANSLATION_MODEL, {
            dtype: "q8", device: "wasm", session_options: safeSessionOptions(),
            progress_callback: progressHandler("OPUS-MT")
          });
          byId(root, "vtMtState").textContent = "Siap · CPU WASM Q8";
          progress("vtModelProgress", 100);
          status("vtModelStatus", "Model siap (" + profileLabel(state.asrBackend) + " + OPUS-MT Q8) dan tersimpan di cache.", state.asrBackend === "wasm-fallback" ? "warning" : "success");
        } catch (error) {
          try { await disposePipeline(state.asr); } catch (e) {}
          state.asr = null; state.translator = null; state.asrBackend = "wasm"; state.asrProfile = "wasm";
          byId(root, "vtAsrState").textContent = "Belum siap"; byId(root, "vtMtState").textContent = "Belum siap";
          status("vtModelStatus", (error && error.message ? error.message : String(error)) + " Periksa koneksi dan coba lagi.", "error"); throw error;
        } finally { state.modelPromise = null; setJobButtons(); }
      })();
      return state.modelPromise;
    }
    byId(root, "vtLoadModels").addEventListener("click", function () { loadModels().catch(function () {}); });
    byId(root, "vtReleaseModels").addEventListener("click", function () { releaseModels(); });

    function ensureProcessGraph() {
      if (state.processAudioContext && state.processAudioContext.state !== "closed") return state.processAudioContext;
      if (!state.processorMedia) throw new Error("Pemutar audio internal belum tersedia.");
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) throw new Error("Web Audio API tidak tersedia.");
      var ctx = new AudioCtx(), source = ctx.createMediaElementSource(state.processorMedia);
      var processor = ctx.createScriptProcessor(4096, 2, 2), gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(processor); processor.connect(gain); gain.connect(ctx.destination);
      processor.onaudioprocess = function (event) {
        var inputBuffer = event.inputBuffer, outputBuffer = event.outputBuffer;
        var channels = Math.max(1, inputBuffer.numberOfChannels || 1);
        var left = inputBuffer.getChannelData(0), right = channels > 1 ? inputBuffer.getChannelData(1) : left;
        for (var oc = 0; oc < outputBuffer.numberOfChannels; oc++) outputBuffer.getChannelData(oc).fill(0);
        if (!state.captureEnabled || state.cancelled || state.segmentBusy || !state.processorMedia || state.processorMedia.paused) return;
        var mono = new Float32Array(left.length);
        for (var i = 0; i < mono.length; i++) mono[i] = (left[i] + right[i]) * 0.5;
        state.pendingSamples.push(mono); state.pendingCount += mono.length;
        if (state.pendingCount >= ctx.sampleRate * SEGMENT_SECONDS) {
          state.captureEnabled = false; pauseProcessorMedia(); processPendingSegment(false);
        }
      };
      state.processAudioContext = ctx; state.processSource = source; state.processProcessor = processor; state.processGain = gain;
      return ctx;
    }

    function ensureExportGraph() {
      if (state.exportAudioContext && state.exportAudioContext.state !== "closed") return state.exportAudioContext;
      if (!state.media) throw new Error("Preview video belum tersedia.");
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) throw new Error("Web Audio API tidak tersedia.");
      var ctx = new AudioCtx(), source = ctx.createMediaElementSource(state.media);
      var dest = ctx.createMediaStreamDestination(), monitorGain = ctx.createGain();
      monitorGain.gain.value = 1;
      source.connect(dest); source.connect(monitorGain); monitorGain.connect(ctx.destination);
      state.exportAudioContext = ctx; state.exportSource = source; state.exportMonitorGain = monitorGain; state.streamDestination = dest;
      return ctx;
    }

    function to16k(chunks, sourceRate) {
      var total = chunks.reduce(function (sum, chunk) { return sum + chunk.length; }, 0);
      var combined = new Float32Array(total), offset = 0;
      chunks.forEach(function (chunk) { combined.set(chunk, offset); offset += chunk.length; });
      if (sourceRate === SAMPLE_RATE) return combined;
      var outLength = Math.max(1, Math.floor(total * SAMPLE_RATE / sourceRate)), output = new Float32Array(outLength), ratio = sourceRate / SAMPLE_RATE;
      for (var i = 0; i < outLength; i++) {
        var pos = i * ratio, left = Math.floor(pos), frac = pos - left;
        var a = combined[Math.min(left, total - 1)] || 0, b = combined[Math.min(left + 1, total - 1)] || 0;
        output[i] = a + (b - a) * frac;
      }
      return output;
    }
    function nextId() { uid += 1; return uid; }
    function appendTranslated(text, start, end) {
      text = String(text || "").trim(); if (!text) return;
      var duration = state.media && Number.isFinite(state.media.duration) ? state.media.duration : end;
      var a = Math.max(0, Number(start) || 0), b = Math.max(a + 0.5, Number(end) || a + 2.5);
      if (Number.isFinite(duration) && duration > 0) b = Math.min(b, duration);
      if (b <= a) b = a + 0.7;
      state.subtitles.push({ id: nextId(), start: a, end: b, text: text });
    }
    async function translateAsrResult(result, baseTime, segmentDuration, token, rate) {
      var rows = Array.isArray(result && result.chunks) ? result.chunks : [];
      if (!rows.length && result && result.text) rows = [{ text: result.text, timestamp: [0, segmentDuration] }];
      for (var i = 0; i < rows.length; i++) {
        if (state.cancelled || token !== state.jobToken) return;
        var line = String(rows[i].text || "").trim(); if (!line) continue;
        var translated = await state.translator(line, { max_new_tokens: 128 });
        if (token !== state.jobToken || state.cancelled) return;
        var text = Array.isArray(translated) ? translated[0] && translated[0].translation_text : translated && translated.translation_text;
        var stamp = rows[i].timestamp || rows[i].timestamps || [0, segmentDuration];
        var start = Number.isFinite(stamp[0]) ? stamp[0] : 0, end = Number.isFinite(stamp[1]) ? stamp[1] : Math.min(segmentDuration, start + 4);
        appendTranslated(text || line, baseTime + start * rate, baseTime + end * rate);
      }
    }

    async function processPendingSegment(finalSegment) {
      if (state.segmentBusy || !state.isTranscribing) return;
      var token = state.jobToken, chunks = state.pendingSamples, sampleCount = state.pendingCount;
      state.pendingSamples = []; state.pendingCount = 0;
      if (!sampleCount) {
        if (finalSegment || state.mediaEnded) finishTranscription(token);
        else if (state.isPaused) { status("vtJobStatus", "Terjeda. Tekan Lanjutkan untuk meneruskan."); setJobButtons(); }
        return;
      }
      state.segmentBusy = true;
      var baseTime = state.segmentStart, rate = state.activeRate, sourceDuration = 0;
      try {
        var pcm = to16k(chunks, state.processAudioContext.sampleRate);
        var capturedDuration = pcm.length / SAMPLE_RATE;
        sourceDuration = capturedDuration * rate;
        status("vtJobStatus", "Mengenali & menerjemahkan " + secondsLabel(baseTime) + "–" + secondsLabel(baseTime + sourceDuration) + "…");
        var result = await runAsrWithFallback(pcm);
        if (token !== state.jobToken) return;
        if (!state.cancelled) {
          await translateAsrResult(result, baseTime, capturedDuration, token, rate);
          if (token !== state.jobToken) return;
          if (!state.cancelled) {
            state.completedThrough = Math.max(state.completedThrough, Math.min(Number(state.processorMedia.duration) || Infinity, baseTime + sourceDuration));
            renderSubtitles();
            var mediaDuration = state.processorMedia && Number(state.processorMedia.duration);
            progress("vtJobProgress", mediaDuration > 0 ? state.completedThrough / mediaDuration * 100 : 0);
            status("vtJobStatus", "Selesai sampai " + secondsLabel(state.completedThrough) + " · " + state.subtitles.length + " baris subtitle.");
            await recycleGpuAsrPipeline(token);
            if (token !== state.jobToken) return;
          }
        }
      } catch (error) {
        if (token !== state.jobToken) return;
        state.lastError = error && error.message ? error.message : String(error);
        status("vtJobStatus", "Segmen gagal: " + state.lastError, "error"); state.cancelled = true;
      } finally { if (token === state.jobToken) state.segmentBusy = false; }
      if (token !== state.jobToken) return;
      if (state.cancelled) { finishTranscription(token); return; }
      if (finalSegment || state.mediaEnded || (state.processorMedia && state.processorMedia.ended)) { finishTranscription(token); return; }
      if (state.pauseRequested || state.isPaused) {
        state.captureEnabled = false; state.isPaused = true;
        if (state.processorMedia) pauseProcessorMedia();
        if (state.processorMedia && state.completedThrough >= 0) {
          try { if (Math.abs((Number(state.processorMedia.currentTime) || 0) - state.completedThrough) > 0.08) state.processorMedia.currentTime = state.completedThrough; } catch (e) {}
        }
        status("vtJobStatus", "Terjeda pada " + secondsLabel(state.completedThrough) + ". Tekan Lanjutkan untuk meneruskan.");
        setJobButtons(); return;
      }
      if (state.processorMedia && state.isTranscribing) {
        state.segmentStart = Number(state.processorMedia.currentTime) || (baseTime + sourceDuration);
        state.captureEnabled = true;
        try { await state.processorMedia.play(); }
        catch (error) {
          if (token !== state.jobToken) return;
          state.captureEnabled = false; state.isPaused = true;
          status("vtJobStatus", "Browser menghentikan audio internal. Ketuk Lanjutkan untuk meneruskan.", "error"); setJobButtons();
        }
      }
    }

    function finishTranscription(token) {
      if (token != null && token !== state.jobToken) return;
      if (!state.isTranscribing) return;
      var wasCancelled = state.cancelled;
      state.captureEnabled = false; state.isTranscribing = false; state.isPaused = false; state.pauseRequested = false; state.cancelled = false;
      if (state.processorMedia) pauseProcessorMedia();
      renderSubtitles();
      var total = state.processorMedia && Number(state.processorMedia.duration);
      if (!wasCancelled && !state.lastError && state.mediaEnded && total > 0) state.completedThrough = total;
      progress("vtJobProgress", total > 0 ? state.completedThrough / total * 100 : 0);
      if (state.lastError) status("vtJobStatus", "Berhenti karena kesalahan: " + state.lastError, "error");
      else if (wasCancelled) status("vtJobStatus", "Dihentikan di " + secondsLabel(state.completedThrough) + ". Subtitle yang selesai tetap disimpan.", "warning");
      else status("vtJobStatus", state.subtitles.length ? "Selesai. Periksa timeline & editor sebelum ekspor." : "Selesai, tetapi tidak ada ucapan terdeteksi.", state.subtitles.length ? "success" : "error");
      setJobButtons();
    }

    async function startTranscription() {
      if (!state.file || !state.processorMedia) return;
      if (!state.asr || !state.translator) { setInspTab("model"); status("vtJobStatus", "Siapkan kedua model terlebih dahulu pada tab Model & GPU.", "error"); return; }
      if (state.isTranscribing && !state.isPaused) return;
      if (state.isTranscribing && state.segmentBusy) { status("vtJobStatus", "Tunggu segmen aktif selesai, lalu tekan Lanjutkan."); return; }
      try {
        var ctx = ensureProcessGraph(); await ctx.resume();
        var freshJob = !state.isTranscribing;
        if (!Number.isFinite(state.processorMedia.duration) || state.processorMedia.duration <= 0) throw new Error("Audio belum siap dibaca. Tunggu sebentar lalu coba lagi.");
        if (freshJob) {
          state.jobToken += 1; state.lastError = ""; state.cancelled = false; state.mediaEnded = false;
          state.pendingSamples = []; state.pendingCount = 0; state.segmentBusy = false;
          state.completedThrough = Math.max(0, Math.min(state.completedThrough, state.processorMedia.duration));
          state.processorMedia.currentTime = state.completedThrough > 0.2 ? state.completedThrough : 0;
          state.activeRate = Number(byId(root, "vtProcessingSpeed").value) || 1;
          state.processorMedia.playbackRate = state.activeRate;
          try { state.processorMedia.preservesPitch = true; state.processorMedia.webkitPreservesPitch = true; } catch (e) {}
          state.segmentStart = Number(state.processorMedia.currentTime) || 0;
          state.isTranscribing = true;
        }
        var resumeAt = Math.max(0, Math.min(state.completedThrough, Number(state.processorMedia.duration) || state.completedThrough));
        if (!freshJob && state.isPaused) { try { state.processorMedia.currentTime = resumeAt; } catch (e) {} }
        state.cancelled = false; state.isPaused = false; state.pauseRequested = false; state.captureEnabled = true;
        state.segmentStart = resumeAt;
        status("vtJobStatus", (isGpuProfile(state.asrBackend) ? "Whisper GPU" : "Whisper CPU") + " berjalan dari " + secondsLabel(resumeAt) + ".");
        setJobButtons();
        await state.processorMedia.play();
      } catch (error) {
        state.captureEnabled = false;
        if (state.isTranscribing) { state.isPaused = true; setJobButtons(); }
        status("vtJobStatus", (error && error.message ? error.message : String(error)) + " Pastikan halaman aktif, lalu tekan Lanjutkan.", "error");
      }
    }
    function pauseTranscription() {
      if (!state.isTranscribing || state.isPaused) return;
      state.isPaused = true; state.pauseRequested = true; state.captureEnabled = false;
      if (state.processorMedia) pauseProcessorMedia();
      if (!state.segmentBusy && state.pendingCount > 0) processPendingSegment(false);
      else if (!state.segmentBusy) { status("vtJobStatus", "Terjeda pada " + secondsLabel(state.completedThrough) + "."); setJobButtons(); }
      else status("vtJobStatus", "Menjeda setelah segmen saat ini selesai…");
      setJobButtons();
    }
    function stopTranscription() {
      if (!state.isTranscribing) return;
      state.cancelled = true; state.captureEnabled = false; state.isPaused = false; state.pauseRequested = false;
      if (state.processorMedia) pauseProcessorMedia();
      if (!state.segmentBusy) finishTranscription();
      else status("vtJobStatus", "Menghentikan setelah inferensi saat ini selesai…");
    }
    byId(root, "vtStart").addEventListener("click", startTranscription);
    byId(root, "vtPause").addEventListener("click", pauseTranscription);
    byId(root, "vtStop").addEventListener("click", stopTranscription);

    function selectedRows() {
      var ids = Array.prototype.map.call(subList.querySelectorAll(".vt-sub-select:checked"), function (check) {
        var row = check.closest(".vt-sub-item"); return row && Number(row.dataset.id);
      }).filter(Number.isFinite);
      return ids.map(function (id) { return state.subtitles.find(function (item) { return item.id === id; }); }).filter(Boolean);
    }
    function updateFromInput(event) {
      var row = event.target.closest && event.target.closest(".vt-sub-item"); if (!row) return;
      var item = state.subtitles.find(function (entry) { return String(entry.id) === row.dataset.id; }); if (!item) return;
      if (event.target.classList.contains("vt-start")) item.start = timeInputSeconds(event.target.value);
      if (event.target.classList.contains("vt-end")) item.end = Math.max(item.start + 0.1, timeInputSeconds(event.target.value));
      if (event.target.classList.contains("vt-text")) item.text = event.target.value;
      renderTimeline();
      updateOverlay();
    }
    subList.addEventListener("input", updateFromInput); subList.addEventListener("change", updateFromInput);
    subList.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-action=jump]"); if (!button) return;
      var row = button.closest(".vt-sub-item"), item = row && state.subtitles.find(function (entry) { return String(entry.id) === row.dataset.id; });
      if (item && state.media) {
        if (state.exportAudioContext && state.exportAudioContext.state === "suspended") state.exportAudioContext.resume().catch(function () {});
        state.media.currentTime = item.start;
        var p = state.media.play(); if (p && p.catch) p.catch(function () {});
        updateOverlay();
      }
    });
    byId(root, "vtAddSub").addEventListener("click", function () {
      var start = state.media ? Math.max(0, state.media.currentTime || 0) : 0;
      state.subtitles.push({ id: nextId(), start: start, end: start + 3, text: "Teks subtitle baru" });
      state.subtitles.sort(function (a, b) { return a.start - b.start; }); renderSubtitles();
    });
    byId(root, "vtDeleteSub").addEventListener("click", function () {
      var chosen = selectedRows(); if (!chosen.length) { status("vtJobStatus", "Pilih baris subtitle yang akan dihapus."); return; }
      var ids = chosen.map(function (item) { return item.id; }); state.subtitles = state.subtitles.filter(function (item) { return ids.indexOf(item.id) < 0; }); renderSubtitles();
    });
    byId(root, "vtSplitSub").addEventListener("click", function () {
      var chosen = selectedRows(); if (chosen.length !== 1) { status("vtJobStatus", "Pilih tepat satu baris untuk dibagi."); return; }
      var item = chosen[0], parts = item.text.split(/(?<=[.!?])\s+/).filter(Boolean);
      if (parts.length < 2) {
        var words = item.text.trim().split(/\s+/), middleWord = Math.ceil(words.length / 2);
        if (words.length < 2) { status("vtJobStatus", "Teks terlalu pendek untuk dibagi otomatis."); return; }
        parts = [words.slice(0, middleWord).join(" "), words.slice(middleWord).join(" ")];
      }
      var oldEnd = item.end, middle = item.start + (oldEnd - item.start) * 0.5; item.text = parts[0]; item.end = middle;
      state.subtitles.push({ id: nextId(), start: middle, end: Math.max(middle + 0.2, oldEnd), text: parts.slice(1).join(" ") });
      state.subtitles.sort(function (a, b) { return a.start - b.start; }); renderSubtitles();
    });
    byId(root, "vtMergeSub").addEventListener("click", function () {
      var chosen = selectedRows().sort(function (a, b) { return a.start - b.start; });
      if (chosen.length < 2) { status("vtJobStatus", "Pilih minimal dua baris untuk digabung."); return; }
      var first = chosen[0]; first.start = Math.min.apply(null, chosen.map(function (x) { return x.start; }));
      first.end = Math.max.apply(null, chosen.map(function (x) { return x.end; })); first.text = chosen.map(function (x) { return x.text; }).join(" ");
      var ids = chosen.slice(1).map(function (x) { return x.id; });
      state.subtitles = state.subtitles.filter(function (x) { return ids.indexOf(x.id) < 0; }).sort(function (a, b) { return a.start - b.start; }); renderSubtitles();
    });

    function downloadText(filename, content, type) {
      var blob = new Blob([content], { type: type + ";charset=utf-8" }), url = URL.createObjectURL(blob);
      var a = document.createElement("a"); a.href = url; a.download = filename; a.style.display = "none"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
    }
    function makeSrt() {
      return state.subtitles.slice().sort(function (a, b) { return a.start - b.start; }).map(function (item, index) {
        return (index + 1) + "\r\n" + fmtTime(item.start) + " --> " + fmtTime(item.end) + "\r\n" + item.text.trim() + "\r\n";
      }).join("\r\n");
    }
    function makeVtt() {
      function vttTime(value) { return fmtTime(value).replace(",", "."); }
      return "WEBVTT\r\n\r\n" + state.subtitles.slice().sort(function (a, b) { return a.start - b.start; }).map(function (item) {
        return vttTime(item.start) + " --> " + vttTime(item.end) + "\r\n" + escapeVtt(item.text.trim()) + "\r\n";
      }).join("\r\n");
    }
    byId(root, "vtExportSrt").addEventListener("click", function () {
      downloadText(safeFileName(state.file && state.file.name) + ".id.srt", "\uFEFF" + makeSrt(), "application/x-subrip");
    });
    byId(root, "vtExportVtt").addEventListener("click", function () {
      downloadText(safeFileName(state.file && state.file.name) + ".id.vtt", makeVtt(), "text/vtt");
    });

    function wrapCanvasLines(ctx, text, maxWidth) {
      var paragraphs = String(text || "").split("\n"), out = [];
      paragraphs.forEach(function (para) {
        var words = para.trim().split(/\s+/).filter(Boolean);
        if (!words.length) return;
        var line = words[0];
        for (var i = 1; i < words.length; i++) {
          var test = line + " " + words[i];
          if (ctx.measureText(test).width <= maxWidth) line = test;
          else { out.push(line); line = words[i]; }
        }
        out.push(line);
      });
      return out;
    }
    function drawSubtitles(ctx, width, height, time) {
      var current = state.subtitles.filter(function (item) { return time >= item.start && time <= item.end; });
      if (!current.length) return;
      var text = current.map(function (item) { return item.text; }).join("\n");
      var size = Math.max(18, Math.round(Math.min(width, height) * 0.042));
      var padX = Math.round(size * 0.45), padY = Math.round(size * 0.3), maxWidth = width * 0.86;
      ctx.save(); ctx.font = "700 " + size + "px system-ui, -apple-system, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      var lines = wrapCanvasLines(ctx, text, maxWidth);
      if (!lines.length) { ctx.restore(); return; }
      var lineHeight = size * 1.28;
      var measured = lines.map(function (line) { return Math.min(maxWidth, ctx.measureText(line).width); });
      var boxWidth = Math.max.apply(null, measured) + padX * 2, boxHeight = lines.length * lineHeight + padY * 2;
      var boxTop = height - height * 0.08 - boxHeight;
      ctx.fillStyle = "rgba(18, 16, 13, 0.74)";
      ctx.fillRect((width - boxWidth) / 2, boxTop, boxWidth, boxHeight);
      ctx.fillStyle = "#ffffff";
      lines.forEach(function (line, index) { ctx.fillText(line, width / 2, boxTop + padY + lineHeight * (index + 0.5), maxWidth); });
      ctx.restore();
    }
    function stopExportResources() {
      if (state.exportCanvasFrame) cancelAnimationFrame(state.exportCanvasFrame);
      state.exportCanvasFrame = 0;
      if (state.exportMonitorGain) { try { state.exportMonitorGain.gain.value = 1; } catch (e) {} }
      if (state.exportRecorder && state.exportRecorder.state !== "inactive") { try { state.exportRecorder.stop(); } catch (e) {} }
      state.exportRecorder = null;
    }
    function pickExportMime() {
      var candidates = [
        { mime: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", ext: "mp4", label: "MP4" },
        { mime: "video/mp4;codecs=avc1", ext: "mp4", label: "MP4" },
        { mime: "video/mp4", ext: "mp4", label: "MP4" },
        { mime: "video/webm;codecs=vp9,opus", ext: "webm", label: "WebM" },
        { mime: "video/webm;codecs=vp8,opus", ext: "webm", label: "WebM" },
        { mime: "video/webm", ext: "webm", label: "WebM" }
      ];
      return candidates.find(function (item) { try { return MediaRecorder.isTypeSupported(item.mime); } catch (e) { return false; } }) || null;
    }
    async function exportMp4() {
      if (!state.file || !state.media || !state.subtitles.length || state.exporting) return;
      if (!global.MediaRecorder || !HTMLCanvasElement.prototype.captureStream || !global.MediaStream) {
        status("vtExportStatus", "Browser ini belum mendukung rekam canvas & audio lokal. Gunakan ekspor SRT/VTT.", "error"); return;
      }
      var picked = pickExportMime();
      if (!picked) { status("vtExportStatus", "Browser ini tidak mendukung MediaRecorder video (MP4/WebM). Gunakan SRT/VTT.", "error"); return; }
      if (state.file.size > 120 * 1024 * 1024 || (state.media.duration || 0) > 900) {
        if (!global.confirm("Ukuran/durasi sumber cukup besar. Ekspor video dirakit di memori perangkat. Lanjutkan?")) return;
      }
      var video = state.media, originalControls = video.controls, width = video.videoWidth, height = video.videoHeight;
      if (!width || !height) { status("vtExportStatus", "Resolusi video belum terbaca.", "error"); return; }
      var canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
      var ctx2d = canvas.getContext("2d", { alpha: false }); if (!ctx2d) { status("vtExportStatus", "Canvas 2D tidak tersedia.", "error"); return; }
      var audioCtx;
      try { audioCtx = ensureExportGraph(); await audioCtx.resume(); }
      catch (error) { status("vtExportStatus", "Audio asli tidak dapat disiapkan: " + error.message, "error"); return; }
      if (state.exportMonitorGain) state.exportMonitorGain.gain.value = 0;
      var videoStream = canvas.captureStream(30), tracks = videoStream.getVideoTracks().slice();
      if (state.streamDestination && state.streamDestination.stream) state.streamDestination.stream.getAudioTracks().forEach(function (track) { tracks.push(track); });
      if (!tracks.length) { if (state.exportMonitorGain) state.exportMonitorGain.gain.value = 1; status("vtExportStatus", "Tidak ada trek untuk direkam.", "error"); return; }
      var combined = new MediaStream(tracks); state.exportChunks = []; state.exportCancelled = false;
      var bitrate = width * height >= 3840 * 2160 ? 22000000 : width * height >= 1920 * 1080 ? 12000000 : 8000000, recorder;
      try { recorder = new MediaRecorder(combined, { mimeType: picked.mime, videoBitsPerSecond: bitrate, audioBitsPerSecond: 192000 }); }
      catch (error) {
        if (state.exportMonitorGain) state.exportMonitorGain.gain.value = 1;
        status("vtExportStatus", "MediaRecorder gagal dimulai: " + error.message, "error");
        tracks.forEach(function (t) { t.stop(); }); return;
      }
      state.exportRecorder = recorder; state.exporting = true; video.controls = false; setJobButtons();
      status("vtExportStatus", "Merekam video + subtitle ke " + picked.label + " lokal. Jangan pindah tab."); progress("vtJobProgress", 0);
      var draw = function () {
        if (!state.exporting) return;
        try {
          ctx2d.drawImage(video, 0, 0, width, height);
          drawSubtitles(ctx2d, width, height, video.currentTime || 0);
          progress("vtJobProgress", video.duration > 0 ? video.currentTime / video.duration * 100 : 0);
        } catch (e) {}
        if (!video.ended && state.exporting) state.exportCanvasFrame = requestAnimationFrame(draw);
      };
      recorder.ondataavailable = function (event) { if (event.data && event.data.size) state.exportChunks.push(event.data); };
      recorder.onerror = function (event) {
        status("vtExportStatus", "Ekspor video gagal: " + (event.error && event.error.message || "kesalahan MediaRecorder"), "error");
        state.exportCancelled = true;
        var wasInactive = recorder.state === "inactive";
        stopExportResources();
        if (wasInactive) {
          tracks.forEach(function (track) { try { track.stop(); } catch (e) {} });
          state.exportChunks = []; state.exporting = false; video.controls = originalControls; setJobButtons();
        }
      };
      recorder.onstop = function () {
        if (state.exportCanvasFrame) cancelAnimationFrame(state.exportCanvasFrame); state.exportCanvasFrame = 0;
        if (state.exportMonitorGain) { try { state.exportMonitorGain.gain.value = 1; } catch (e) {} }
        tracks.forEach(function (track) { try { track.stop(); } catch (e) {} });
        if (state.exportCancelled) {
          state.exportChunks = []; state.exporting = false; state.exportRecorder = null; video.controls = originalControls;
          try { video.pause(); } catch (e) {}
          status("vtExportStatus", "Ekspor video dibatalkan.", "warning"); setJobButtons(); return;
        }
        var blob = new Blob(state.exportChunks, { type: picked.mime.split(";")[0] || "video/mp4" });
        state.exportChunks = []; state.exporting = false; state.exportRecorder = null; video.controls = originalControls; setJobButtons();
        if (!blob.size) { status("vtExportStatus", "Browser tidak menghasilkan data video. Gunakan SRT/VTT.", "error"); return; }
        var url = URL.createObjectURL(blob), a = document.createElement("a");
        a.href = url; a.download = safeFileName(state.file.name) + ".id." + picked.ext;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
        status("vtExportStatus", picked.label + " siap diunduh (" + humanBytes(blob.size) + ").", "success");
        progress("vtJobProgress", 100);
        if (video.paused || video.ended) video.currentTime = 0;
      };
      try {
        if (video.ended || video.currentTime > 0) video.currentTime = 0;
        await video.play(); draw(); recorder.start(1000);
        video.addEventListener("ended", function onEnded() { video.removeEventListener("ended", onEnded); if (recorder.state !== "inactive") recorder.stop(); }, { once: true });
      } catch (error) {
        video.controls = originalControls;
        status("vtExportStatus", "Tidak dapat mulai ekspor: " + error.message, "error");
        state.exportCancelled = true; stopExportResources(); state.exporting = false; setJobButtons();
      }
    }
    byId(root, "vtExportMp4").addEventListener("click", exportMp4);
    byId(root, "vtCancelExport").addEventListener("click", function () {
      if (!state.exporting) return;
      state.exportCancelled = true;
      try { if (state.media) state.media.pause(); } catch (e) {}
      stopExportResources();
    });

    document.addEventListener("visibilitychange", function () {
      if (document.hidden && state.isTranscribing && !state.isPaused) pauseTranscription();
    });
    setJobButtons(); renderSubtitles();
    global.addEventListener("pagehide", function () {
      try { if (state.media) state.media.pause(); if (state.processorMedia) state.processorMedia.pause(); } catch (e) {}
      state.cancelled = true; state.captureEnabled = false; stopExportResources(); clearProcessGraph(); clearExportGraph();
      try { if (state.asr && typeof state.asr.dispose === "function") state.asr.dispose(); } catch (e) {}
      try { if (state.translator && typeof state.translator.dispose === "function") state.translator.dispose(); } catch (e) {}
      state.asr = null; state.translator = null;
      if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
    }, { once: true });
  }

  global.VideoTranslatorApp = { mount: mount, version: "3.0.0" };
})(window);

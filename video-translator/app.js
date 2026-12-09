/* Video Translator v1.0.0
 * Browser-local Whisper -> English -> Indonesian subtitle workflow.
 * Models stay in Transformers.js browser cache; source media is never uploaded.
 */
(function (global) {
  "use strict";

  var ASR_MODEL = "onnx-community/whisper-base";
  var TRANSLATION_MODEL = "Xenova/opus-mt-en-id";
  var TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";
  var SAMPLE_RATE = 16000;
  var SEGMENT_SECONDS = 24;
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
  function timeInputSeconds(value) {
    var n = Number(value);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  }

  function mount(root) {
    if (!root || root.dataset.vtMounted === "1") return;
    root.dataset.vtMounted = "1";
    root.innerHTML = [
      '<header class="vt-hero">',
      ' <p class="vt-kicker">Studio Terjemahan Lokal · VideoPlayer</p>',
      ' <h1 id="vtHeading">Video Translator</h1>',
      ' <p class="vt-muted">Buat subtitle Bahasa Indonesia dari video atau audio. Pengenalan suara dan penerjemahan berjalan di browser, bukan di server.</p>',
      '</header>',
      '<section class="vt-card" aria-labelledby="vtSourceTitle">',
      ' <h2 id="vtSourceTitle">1. Pilih video atau audio</h2>',
      ' <input class="vt-file-input" id="vtFileInput" type="file" accept="video/*,audio/*">',
      ' <div class="vt-drop" id="vtDrop">',
      '  <strong>Masukkan berkas dari perangkat</strong>',
      '  <span class="vt-muted">Format yang didukung bergantung pada pemutar Safari/Android.</span>',
      '  <button class="vt-btn" id="vtChooseFile" type="button">Pilih video / audio</button>',
      '  <span class="vt-muted" id="vtFileInfo">Belum ada berkas dipilih.</span>',
      ' </div>',
      ' <div class="vt-media-wrap" id="vtMediaWrap" hidden></div>',
      ' <p class="vt-warning">Pemrosesan video panjang dan resolusi tinggi dibatasi RAM, ruang penyimpanan, dan kemampuan encoder perangkat. Biarkan halaman tetap terbuka serta layar aktif selama proses.</p>',
      '</section>',
      '<section class="vt-card" aria-labelledby="vtModelTitle">',
      ' <h2 id="vtModelTitle">2. Siapkan model offline</h2>',
      ' <div class="vt-model-grid">',
      '  <div class="vt-model"><strong>Whisper Base multilingual</strong><span class="vt-muted">Deteksi ucapan otomatis dan transkripsi/terjemahan ke Inggris</span><span id="vtAsrState">Belum dimuat</span></div>',
      '  <div class="vt-model"><strong>OPUS-MT English → Indonesian</strong><span class="vt-muted">Terjemahan teks lokal ke Bahasa Indonesia</span><span id="vtMtState">Belum dimuat</span></div>',
      ' </div>',
      ' <button class="vt-btn" id="vtLoadModels" type="button">Unduh / siapkan model</button>',
      ' <div class="vt-progress" aria-hidden="true"><span id="vtModelProgress"></span></div>',
      ' <p class="vt-status" id="vtModelStatus" role="status" aria-live="polite">Unduhan model pertama membutuhkan internet. Transformers.js menyimpan bobot model dan WASM di Cache API browser untuk pemakaian berikutnya.</p>',
      ' <p class="vt-footnote">Alur bahasa: Whisper mengenali bahasa sumber secara otomatis dan mengalihbahasakan ucapan ke Inggris; OPUS-MT menerjemahkan Inggris ke Indonesia. Hasil bahasa perantara dapat memengaruhi nuansa terjemahan.</p>',
      '</section>',
      '<section class="vt-card" aria-labelledby="vtRunTitle">',
      ' <h2 id="vtRunTitle">3. Buat subtitle Indonesia</h2>',
      ' <div class="vt-rowline"><button class="vt-btn" id="vtStart" type="button" disabled>Mulai terjemahkan</button><button class="vt-btn ghost" id="vtStop" type="button" disabled>Hentikan</button></div>',
      ' <div class="vt-progress" aria-hidden="true"><span id="vtJobProgress"></span></div>',
      ' <p class="vt-status" id="vtJobStatus" role="status" aria-live="polite">Pilih berkas dan siapkan model terlebih dahulu.</p>',
      '</section>',
      '<section class="vt-card" aria-labelledby="vtEditorTitle">',
      ' <h2 id="vtEditorTitle">4. Editor subtitle</h2>',
      ' <p class="vt-muted">Edit teks dan waktu mulai/selesai. Anda dapat menambah, menghapus, membagi, atau menggabungkan baris.</p>',
      ' <div class="vt-editor-toolbar">',
      '  <button class="vt-btn ghost" id="vtAddSub" type="button">Tambah baris</button>',
      '  <button class="vt-btn ghost" id="vtSplitSub" type="button">Bagi pilihan</button>',
      '  <button class="vt-btn ghost" id="vtMergeSub" type="button">Gabung pilihan</button>',
      '  <button class="vt-btn danger" id="vtDeleteSub" type="button">Hapus pilihan</button>',
      ' </div>',
      ' <div class="vt-sub-list" id="vtSubList"><div class="vt-empty">Belum ada subtitle. Jalankan terjemahan atau tambahkan baris secara manual.</div></div>',
      '</section>',
      '<section class="vt-card" aria-labelledby="vtExportTitle">',
      ' <h2 id="vtExportTitle">5. Preview dan ekspor</h2>',
      ' <p class="vt-muted">Preview menampilkan subtitle pada waktu pemutaran. Konten audio sumber tetap digunakan; MP4 akan mengenkode ulang audio sesuai encoder browser.</p>',
      ' <div class="vt-rowline">',
      '  <button class="vt-btn ghost" id="vtExportSrt" type="button" disabled>Ekspor SRT</button>',
      '  <button class="vt-btn ghost" id="vtExportVtt" type="button" disabled>Ekspor VTT</button>',
      '  <button class="vt-btn" id="vtExportMp4" type="button" disabled>Ekspor MP4 + subtitle</button>',
      ' </div>',
      ' <p class="vt-status" id="vtExportStatus" role="status" aria-live="polite">MP4 hanya tersedia bila Safari/browser menyediakan MediaRecorder MP4 dan pengambilan audio asli. Berkas hasil sementara dirakit di memori browser.</p>',
      ' <p class="vt-warning">Catatan ekspor: karena API browser tidak menyediakan jalur tulis MP4 streaming lintas iPhone/Android secara seragam, ekspor video dirakit sebagai Blob di memori. Untuk video sangat panjang, ekspor dapat gagal karena batas memori. SRT/VTT lebih ringan.</p>',
      '</section>',
      '<footer class="vt-footnote">Video Translator tidak mengirim media ke server. Model diunduh dari Hugging Face hanya saat pertama kali diperlukan. Jangan tutup tab selama pengenalan suara, penerjemahan, atau ekspor berlangsung.</footer>'
    ].join("");

    var state = {
      file: null, objectUrl: "", media: null, mediaKind: "", subtitles: [],
      transformer: null, asr: null, translator: null, modelPromise: null,
      audioContext: null, mediaSource: null, processor: null, gain: null, streamDestination: null,
      captureEnabled: false, pendingSamples: [], pendingCount: 0, segmentStart: 0,
      segmentBusy: false, isTranscribing: false, cancelled: false, mediaEnded: false,
      exportRecorder: null, exportChunks: [], exportCanvasFrame: 0, exportCanvas: null,
      exporting: false, exportCancelled: false, jobToken: 0, lastError: ""
    };

    var input = byId(root, "vtFileInput");
    var drop = byId(root, "vtDrop");
    var mediaWrap = byId(root, "vtMediaWrap");
    var subList = byId(root, "vtSubList");

    function status(id, message, kind) {
      var el = byId(root, id);
      if (!el) return;
      el.textContent = message || "";
      if (kind) el.dataset.kind = kind; else delete el.dataset.kind;
    }
    function progress(id, value) {
      var el = byId(root, id);
      if (el) el.style.width = Math.max(0, Math.min(100, Number(value) || 0)) + "%";
    }
    function setJobButtons() {
      byId(root, "vtStart").disabled = !state.file || !state.asr || !state.translator || state.isTranscribing || state.exporting;
      byId(root, "vtStop").disabled = !state.isTranscribing;
      byId(root, "vtExportSrt").disabled = !state.subtitles.length || state.isTranscribing || state.exporting;
      byId(root, "vtExportVtt").disabled = !state.subtitles.length || state.isTranscribing || state.exporting;
      byId(root, "vtExportMp4").disabled = !state.subtitles.length || state.mediaKind !== "video" || state.isTranscribing || state.exporting;
      byId(root, "vtLoadModels").disabled = !!state.modelPromise || state.exporting;
    }
    function updateOverlay() {
      if (!state.media || state.mediaKind !== "video") return;
      var t = Number(state.media.currentTime) || 0;
      var current = state.subtitles.find(function (s) { return t >= s.start && t <= s.end; });
      var overlay = byId(root, "vtOverlayText");
      if (overlay) overlay.textContent = current ? current.text : "";
    }

    function renderSubtitles() {
      if (!state.subtitles.length) {
        subList.innerHTML = '<div class="vt-empty">Belum ada subtitle. Jalankan terjemahan atau tambahkan baris secara manual.</div>';
      } else {
        subList.innerHTML = state.subtitles.map(function (s) {
          return '<article class="vt-sub-item" data-id="' + s.id + '">' +
            '<div class="vt-sub-head"><input type="checkbox" class="vt-sub-select" aria-label="Pilih subtitle ' + s.id + '">' +
            '<strong>Baris ' + s.id + '</strong><button type="button" class="vt-btn ghost vt-jump" data-action="jump">Preview waktu</button></div>' +
            '<div class="vt-sub-times"><label>Mulai (detik)<input class="vt-start" type="number" min="0" step="0.1" value="' + s.start.toFixed(1) + '"></label>' +
            '<label>Selesai (detik)<input class="vt-end" type="number" min="0" step="0.1" value="' + s.end.toFixed(1) + '"></label></div>' +
            '<div class="vt-sub-text"><label>Teks subtitle<textarea class="vt-text" rows="2" spellcheck="true"></textarea></label></div>' +
            '</article>';
        }).join("");
        Array.prototype.forEach.call(subList.querySelectorAll(".vt-sub-item"), function (row) {
          var item = state.subtitles.find(function (s) { return String(s.id) === row.dataset.id; });
          if (item) row.querySelector(".vt-text").value = item.text;
        });
      }
      var has = state.subtitles.length > 0;
      byId(root, "vtExportSrt").disabled = !has || state.isTranscribing || state.exporting;
      byId(root, "vtExportVtt").disabled = !has || state.isTranscribing || state.exporting;
      byId(root, "vtExportMp4").disabled = !has || state.mediaKind !== "video" || state.isTranscribing || state.exporting;
      updateOverlay();
    }

    function clearMediaGraph() {
      state.captureEnabled = false;
      if (state.processor) { try { state.processor.disconnect(); } catch (e) {} state.processor.onaudioprocess = null; }
      if (state.mediaSource) { try { state.mediaSource.disconnect(); } catch (e) {} }
      if (state.gain) { try { state.gain.disconnect(); } catch (e) {} }
      if (state.audioContext && state.audioContext.state !== "closed") { try { state.audioContext.close(); } catch (e) {} }
      state.audioContext = state.mediaSource = state.processor = state.gain = state.streamDestination = null;
    }
    function clearCurrentFile() {
      /* Invalidate any in-flight inference before releasing the previous media graph. */
      state.jobToken += 1;
      state.cancelled = true;
      state.captureEnabled = false;
      state.isTranscribing = false;
      state.segmentBusy = false;
      state.pendingSamples = [];
      state.pendingCount = 0;
      state.lastError = "";
      if (state.media) {
        try { state.media.pause(); } catch (e) {}
        state.media.removeAttribute("src");
        try { state.media.load(); } catch (e) {}
      }
      clearMediaGraph();
      if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
      state.file = null; state.objectUrl = ""; state.media = null; state.mediaKind = "";
      state.subtitles = [];
      mediaWrap.innerHTML = ""; mediaWrap.hidden = true;
      byId(root, "vtFileInfo").textContent = "Belum ada berkas dipilih.";
      status("vtJobStatus", "Pilih berkas dan siapkan model terlebih dahulu.");
      progress("vtJobProgress", 0);
      renderSubtitles(); setJobButtons();
    }

    function selectFile(file) {
      if (!file) return;
      if (state.exporting) {
        status("vtExportStatus", "Tunggu ekspor MP4 selesai sebelum mengganti berkas sumber.", "error");
        return;
      }
      if (!/^video\//i.test(file.type) && !/^audio\//i.test(file.type)) {
        status("vtJobStatus", "Jenis berkas tidak dikenali sebagai audio atau video.", "error");
        return;
      }
      clearCurrentFile();
      state.file = file;
      state.objectUrl = URL.createObjectURL(file);
      state.mediaKind = /^video\//i.test(file.type) ? "video" : "audio";
      var media = document.createElement(state.mediaKind === "video" ? "video" : "audio");
      media.id = "vtMediaElement";
      media.className = state.mediaKind === "video" ? "vt-media" : "vt-audio";
      media.controls = true;
      media.preload = "metadata";
      if (state.mediaKind === "video") media.playsInline = true;
      media.src = state.objectUrl;
      media.addEventListener("timeupdate", updateOverlay);
      media.addEventListener("seeked", updateOverlay);
      media.addEventListener("loadedmetadata", function () {
        var duration = Number.isFinite(media.duration) ? secondsLabel(media.duration) : "durasi tidak terbaca";
        byId(root, "vtFileInfo").textContent = file.name + " · " + humanBytes(file.size) + " · " + duration;
        if (state.mediaKind === "video") {
          var overlay = document.createElement("div");
          overlay.className = "vt-sub-overlay";
          overlay.id = "vtOverlayText";
          overlay.innerHTML = "<span></span>";
          mediaWrap.appendChild(overlay);
        }
        setJobButtons();
      });
      media.addEventListener("error", function () {
        status("vtJobStatus", "Browser tidak dapat membaca media ini. Coba format lain yang didukung Safari/Android.", "error");
      });
      media.addEventListener("ended", function () {
        if (state.isTranscribing && !state.cancelled) {
          state.mediaEnded = true;
          media.pause();
          processPendingSegment(true);
        }
      });
      mediaWrap.appendChild(media);
      mediaWrap.hidden = false;
      state.media = media;
      byId(root, "vtFileInfo").textContent = file.name + " · " + humanBytes(file.size) + " · membaca metadata…";
      status("vtJobStatus", "Berkas siap. Siapkan model offline sebelum mulai.");
      setJobButtons();
    }

    input.addEventListener("change", function () { selectFile(input.files && input.files[0]); input.value = ""; });
    byId(root, "vtChooseFile").addEventListener("click", function () { input.click(); });
    ["dragenter", "dragover"].forEach(function (name) {
      drop.addEventListener(name, function (event) { event.preventDefault(); drop.classList.add("is-over"); });
    });
    ["dragleave", "drop"].forEach(function (name) {
      drop.addEventListener(name, function (event) { event.preventDefault(); drop.classList.remove("is-over"); });
    });
    drop.addEventListener("drop", function (event) {
      var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      selectFile(file);
    });

    function progressHandler(label) {
      return function (item) {
        if (!item) return;
        var p = Number(item.progress);
        if (Number.isFinite(p)) progress("vtModelProgress", p);
        var fileName = item.file ? String(item.file).split("/").pop() : "";
        var msg = label + (fileName ? ": " + fileName : "");
        if (Number.isFinite(p)) msg += " · " + Math.round(p) + "%";
        if (item.status) msg = label + ": " + item.status + (fileName ? " · " + fileName : "");
        status("vtModelStatus", msg);
      };
    }

    async function loadModels() {
      if (state.asr && state.translator) {
        status("vtModelStatus", "Model sudah siap. Model tetap tersimpan di cache browser.", "success");
        return;
      }
      if (state.modelPromise) return state.modelPromise;
      state.modelPromise = (async function () {
        try {
          status("vtModelStatus", "Memuat runtime AI lokal…");
          progress("vtModelProgress", 1);
          if (!state.transformer) {
            state.transformer = await import(TRANSFORMERS_URL);
          }
          var env = state.transformer.env;
          if (env) {
            /* Use one dedicated persistent Cache API store for model weights/tokenizers.
               Transformers.js supports a Web Cache-compatible customCache; the service
               worker separately caches the small runtime modules from jsDelivr. */
            var modelCacheReady = false;
            if (global.caches && typeof global.caches.open === "function") {
              try {
                env.customCache = await global.caches.open("vp-video-translator-models-v1");
                env.useCustomCache = true;
                env.useBrowserCache = false;
                env.useFSCache = false;
                modelCacheReady = true;
              } catch (cacheError) {
                env.useCustomCache = false;
                env.useBrowserCache = true;
              }
            }
            if (!modelCacheReady) env.useBrowserCache = true;
            if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
              env.backends.onnx.wasm.numThreads = 1;
            }
          }
          var pipeline = state.transformer.pipeline;
          if (typeof pipeline !== "function") throw new Error("Transformers.js berhasil dimuat tetapi pipeline tidak tersedia.");

          byId(root, "vtAsrState").textContent = "Mengunduh / memuat…";
          status("vtModelStatus", "Menyiapkan Whisper Base multilingual. Unduhan pertama dapat besar.");
          state.asr = await pipeline("automatic-speech-recognition", ASR_MODEL, {
            dtype: "q8",
            device: "wasm",
            progress_callback: progressHandler("Whisper")
          });
          byId(root, "vtAsrState").textContent = "Siap · cache browser";

          byId(root, "vtMtState").textContent = "Mengunduh / memuat…";
          status("vtModelStatus", "Menyiapkan model terjemahan English → Indonesian…");
          state.translator = await pipeline("translation", TRANSLATION_MODEL, {
            dtype: "q8",
            device: "wasm",
            progress_callback: progressHandler("OPUS-MT")
          });
          byId(root, "vtMtState").textContent = "Siap · cache browser";
          progress("vtModelProgress", 100);
          status("vtModelStatus", "Kedua model siap. Model tidak dihapus saat Anda mengganti video.", "success");
        } catch (error) {
          state.asr = null; state.translator = null;
          byId(root, "vtAsrState").textContent = "Belum siap";
          byId(root, "vtMtState").textContent = "Belum siap";
          status("vtModelStatus", (error && error.message ? error.message : String(error)) + " Periksa koneksi dan coba lagi.", "error");
          throw error;
        } finally {
          state.modelPromise = null;
          setJobButtons();
        }
      })();
      return state.modelPromise;
    }
    byId(root, "vtLoadModels").addEventListener("click", function () {
      loadModels().catch(function () {});
    });

    function ensureMediaGraph() {
      if (state.audioContext && state.audioContext.state !== "closed") return state.audioContext;
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) throw new Error("Web Audio API tidak tersedia pada browser ini.");
      var ctx = new AudioCtx();
      var source = ctx.createMediaElementSource(state.media);
      var processor = ctx.createScriptProcessor(4096, 2, 2);
      var gain = ctx.createGain();
      var dest = ctx.createMediaStreamDestination();
      gain.gain.value = 1;
      source.connect(processor);
      processor.connect(gain);
      gain.connect(ctx.destination);
      source.connect(dest);
      processor.onaudioprocess = function (event) {
        var inputBuffer = event.inputBuffer, outputBuffer = event.outputBuffer;
        var channels = Math.max(1, inputBuffer.numberOfChannels || 1);
        var left = inputBuffer.getChannelData(0);
        var right = channels > 1 ? inputBuffer.getChannelData(1) : left;
        var outChannels = outputBuffer.numberOfChannels;
        for (var oc = 0; oc < outChannels; oc++) {
          var out = outputBuffer.getChannelData(oc);
          var src = oc === 1 && channels > 1 ? right : left;
          out.set(src.subarray(0, out.length));
        }
        if (!state.captureEnabled || state.cancelled || state.segmentBusy || !state.media || state.media.paused) return;
        var mono = new Float32Array(left.length);
        for (var i = 0; i < mono.length; i++) mono[i] = (left[i] + right[i]) * 0.5;
        state.pendingSamples.push(mono);
        state.pendingCount += mono.length;
        if (state.pendingCount >= ctx.sampleRate * SEGMENT_SECONDS) {
          state.media.pause();
          processPendingSegment(false);
        }
      };
      state.audioContext = ctx; state.mediaSource = source; state.processor = processor; state.gain = gain; state.streamDestination = dest;
      return ctx;
    }

    function to16k(chunks, sourceRate) {
      var total = chunks.reduce(function (sum, x) { return sum + x.length; }, 0);
      var combined = new Float32Array(total), offset = 0;
      chunks.forEach(function (chunk) { combined.set(chunk, offset); offset += chunk.length; });
      if (sourceRate === SAMPLE_RATE) return combined;
      var outLength = Math.max(1, Math.floor(total * SAMPLE_RATE / sourceRate));
      var output = new Float32Array(outLength);
      var ratio = sourceRate / SAMPLE_RATE;
      for (var i = 0; i < outLength; i++) {
        var pos = i * ratio, left = Math.floor(pos), frac = pos - left;
        var a = combined[Math.min(left, total - 1)] || 0;
        var b = combined[Math.min(left + 1, total - 1)] || 0;
        output[i] = a + (b - a) * frac;
      }
      return output;
    }

    function nextId() { uid += 1; return uid; }
    function appendTranslated(text, start, end) {
      text = String(text || "").trim();
      if (!text) return;
      var duration = state.media && Number.isFinite(state.media.duration) ? state.media.duration : end;
      var a = Math.max(0, Number(start) || 0);
      var b = Math.max(a + 0.5, Number(end) || a + 2.5);
      if (Number.isFinite(duration) && duration > 0) b = Math.min(b, duration);
      if (b <= a) b = a + 0.7;
      state.subtitles.push({ id: nextId(), start: a, end: b, text: text });
    }

    async function translateAsrResult(result, baseTime, segmentDuration, token) {
      var rows = Array.isArray(result && result.chunks) ? result.chunks : [];
      if (!rows.length && result && result.text) rows = [{ text: result.text, timestamp: [0, segmentDuration] }];
      for (var i = 0; i < rows.length; i++) {
        if (state.cancelled || token !== state.jobToken) return;
        var line = String(rows[i].text || "").trim();
        if (!line) continue;
        var translated = await state.translator(line, { max_new_tokens: 128 });
        if (token !== state.jobToken || state.cancelled) return;
        var text = Array.isArray(translated) ? translated[0] && translated[0].translation_text : translated && translated.translation_text;
        var stamp = rows[i].timestamp || rows[i].timestamps || [0, segmentDuration];
        var start = Number.isFinite(stamp[0]) ? stamp[0] : 0;
        var end = Number.isFinite(stamp[1]) ? stamp[1] : Math.min(segmentDuration, start + 4);
        appendTranslated(text || line, baseTime + start, baseTime + end);
      }
    }

    async function processPendingSegment(finalSegment) {
      if (state.segmentBusy || !state.isTranscribing) return;
      var token = state.jobToken;
      var chunks = state.pendingSamples;
      var sampleCount = state.pendingCount;
      state.pendingSamples = []; state.pendingCount = 0;
      if (!sampleCount) {
        if (finalSegment || state.mediaEnded) finishTranscription();
        return;
      }
      state.segmentBusy = true;
      var baseTime = state.segmentStart;
      try {
        var pcm = to16k(chunks, state.audioContext.sampleRate);
        var duration = pcm.length / SAMPLE_RATE;
        status("vtJobStatus", "Mengenali ucapan dan menerjemahkan segmen " + secondsLabel(baseTime) + "…");
        var result = await state.asr(pcm, {
          task: "translate",
          return_timestamps: true,
          chunk_length_s: 30,
          stride_length_s: 4
        });
        if (token !== state.jobToken) return;
        if (!state.cancelled) await translateAsrResult(result, baseTime, duration, token);
        if (token !== state.jobToken) return;
        renderSubtitles();
        var mediaDuration = state.media && Number(state.media.duration);
        var doneSeconds = Math.min(mediaDuration > 0 ? mediaDuration : baseTime + duration, baseTime + duration);
        var percent = mediaDuration > 0 ? doneSeconds / mediaDuration * 100 : 0;
        progress("vtJobProgress", percent);
        status("vtJobStatus", "Segmen selesai sampai " + secondsLabel(doneSeconds) + ". " + state.subtitles.length + " baris subtitle tersedia.");
      } catch (error) {
        if (token !== state.jobToken) return;
        state.lastError = error && error.message ? error.message : String(error);
        status("vtJobStatus", "Segmen gagal: " + state.lastError, "error");
        state.cancelled = true;
      } finally {
        if (token === state.jobToken) state.segmentBusy = false;
      }
      if (token !== state.jobToken) return;
      if (state.cancelled) { finishTranscription(token); return; }
      if (finalSegment || state.mediaEnded || (state.media && state.media.ended)) {
        finishTranscription(token);
      } else if (state.media && state.isTranscribing) {
        state.segmentStart = state.media.currentTime || (baseTime + sampleCount / state.audioContext.sampleRate);
        try { await state.media.play(); }
        catch (error) {
          if (token !== state.jobToken) return;
          state.lastError = "Browser menghentikan pemutaran audio. Buka kunci layar dan coba lagi.";
          state.cancelled = true;
          status("vtJobStatus", state.lastError, "error");
          finishTranscription(token);
        }
      }
    }

    function finishTranscription(token) {
      if (token != null && token !== state.jobToken) return;
      if (!state.isTranscribing) return;
      state.captureEnabled = false;
      state.isTranscribing = false;
      state.cancelled = false;
      if (state.media) state.media.controls = true;
      if (state.media && state.media.paused && !state.media.ended) {
        try { state.media.pause(); } catch (e) {}
      }
      renderSubtitles();
      progress("vtJobProgress", state.media && state.media.duration > 0 ? 100 : 0);
      if (state.lastError) {
        status("vtJobStatus", "Proses berhenti karena kesalahan: " + state.lastError + (state.subtitles.length ? " Subtitle yang sudah selesai tetap tersedia." : ""), "error");
      } else {
        status("vtJobStatus", state.subtitles.length ? "Selesai. Periksa dan edit hasil subtitle sebelum ekspor." : "Proses selesai, tetapi tidak ada ucapan yang terdeteksi. Periksa audio sumber.", state.subtitles.length ? "success" : "error");
      }
      setJobButtons();
    }

    function stopTranscription(silent) {
      if (!state.isTranscribing) return;
      state.cancelled = true;
      state.captureEnabled = false;
      if (state.media) { try { state.media.pause(); state.media.controls = true; } catch (e) {} }
      if (!state.segmentBusy) finishTranscription();
      if (!silent) status("vtJobStatus", "Proses dihentikan. Subtitle yang sudah selesai tetap dipertahankan.");
    }

    async function startTranscription() {
      if (!state.file || !state.media) return;
      try {
        if (!state.asr || !state.translator) await loadModels();
        if (state.isTranscribing) return;
        if (!Number.isFinite(state.media.duration) || state.media.duration <= 0) throw new Error("Durasi media belum siap atau tidak bisa dibaca.");
        if (state.media.currentTime > 0.25 && state.subtitles.length === 0) state.media.currentTime = 0;
        if (state.mediaEnded || state.media.ended) state.media.currentTime = 0;
        var ctx = ensureMediaGraph();
        await ctx.resume();
        state.jobToken += 1;
        state.lastError = "";
        state.cancelled = false; state.mediaEnded = false; state.pendingSamples = []; state.pendingCount = 0;
        state.segmentBusy = false; state.isTranscribing = true; state.captureEnabled = true;
        state.segmentStart = state.media.currentTime || 0;
        state.media.controls = false;
        status("vtJobStatus", "Memproses di perangkat. Browser akan berhenti sebentar pada tiap segmen agar memori tetap terkendali.");
        progress("vtJobProgress", 0);
        setJobButtons();
        await state.media.play();
      } catch (error) {
        state.captureEnabled = false; state.isTranscribing = false;
        if (state.media) state.media.controls = true;
        status("vtJobStatus", error && error.message ? error.message : String(error), "error");
        setJobButtons();
      }
    }
    byId(root, "vtStart").addEventListener("click", startTranscription);
    byId(root, "vtStop").addEventListener("click", function () { stopTranscription(false); });

    function selectedRows() {
      var ids = Array.prototype.map.call(subList.querySelectorAll(".vt-sub-select:checked"), function (check) {
        var article = check.closest(".vt-sub-item"); return article && Number(article.dataset.id);
      }).filter(Number.isFinite);
      return ids.map(function (id) { return state.subtitles.find(function (s) { return s.id === id; }); }).filter(Boolean);
    }
    function updateFromInput(event) {
      var row = event.target.closest && event.target.closest(".vt-sub-item");
      if (!row) return;
      var item = state.subtitles.find(function (s) { return String(s.id) === row.dataset.id; });
      if (!item) return;
      if (event.target.classList.contains("vt-start")) item.start = timeInputSeconds(event.target.value);
      if (event.target.classList.contains("vt-end")) item.end = Math.max(item.start + 0.1, timeInputSeconds(event.target.value));
      if (event.target.classList.contains("vt-text")) item.text = event.target.value;
      updateOverlay();
    }
    subList.addEventListener("input", updateFromInput);
    subList.addEventListener("change", updateFromInput);
    subList.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-action=jump]");
      if (!button) return;
      var row = button.closest(".vt-sub-item");
      var item = row && state.subtitles.find(function (s) { return String(s.id) === row.dataset.id; });
      if (item && state.media) { state.media.currentTime = item.start; state.media.play().catch(function () {}); updateOverlay(); }
    });
    byId(root, "vtAddSub").addEventListener("click", function () {
      var start = state.media ? Math.max(0, state.media.currentTime || 0) : 0;
      state.subtitles.push({ id: nextId(), start: start, end: start + 3, text: "Teks subtitle baru" });
      state.subtitles.sort(function (a, b) { return a.start - b.start; });
      renderSubtitles();
      setJobButtons();
    });
    byId(root, "vtDeleteSub").addEventListener("click", function () {
      var chosen = selectedRows();
      if (!chosen.length) { status("vtJobStatus", "Pilih baris subtitle yang akan dihapus."); return; }
      var ids = chosen.map(function (x) { return x.id; });
      state.subtitles = state.subtitles.filter(function (x) { return ids.indexOf(x.id) < 0; });
      renderSubtitles(); setJobButtons();
    });
    byId(root, "vtSplitSub").addEventListener("click", function () {
      var chosen = selectedRows();
      if (chosen.length !== 1) { status("vtJobStatus", "Pilih tepat satu baris untuk dibagi."); return; }
      var item = chosen[0], parts = item.text.split(/(?<=[.!?])\s+/).filter(Boolean);
      if (parts.length < 2) {
        var words = item.text.trim().split(/\s+/), midWord = Math.ceil(words.length / 2);
        if (words.length < 2) { status("vtJobStatus", "Teks terlalu pendek untuk dibagi otomatis."); return; }
        parts = [words.slice(0, midWord).join(" "), words.slice(midWord).join(" ")];
      }
      var originalEnd = item.end;
      var middle = item.start + (originalEnd - item.start) * 0.5;
      item.text = parts[0]; item.end = middle;
      state.subtitles.push({ id: nextId(), start: middle, end: Math.max(middle + 0.2, originalEnd), text: parts.slice(1).join(" ") });
      state.subtitles.sort(function (a, b) { return a.start - b.start; });
      renderSubtitles(); setJobButtons();
    });
    byId(root, "vtMergeSub").addEventListener("click", function () {
      var chosen = selectedRows().sort(function (a, b) { return a.start - b.start; });
      if (chosen.length < 2) { status("vtJobStatus", "Pilih minimal dua baris untuk digabung."); return; }
      var first = chosen[0];
      first.start = Math.min.apply(null, chosen.map(function (x) { return x.start; }));
      first.end = Math.max.apply(null, chosen.map(function (x) { return x.end; }));
      first.text = chosen.map(function (x) { return x.text; }).join(" ");
      var ids = chosen.slice(1).map(function (x) { return x.id; });
      state.subtitles = state.subtitles.filter(function (x) { return ids.indexOf(x.id) < 0; }).sort(function (a, b) { return a.start - b.start; });
      renderSubtitles(); setJobButtons();
    });

    function downloadText(filename, content, type) {
      var blob = new Blob([content], { type: type + ";charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a"); a.href = url; a.download = filename; a.style.display = "none";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
    }
    function makeSrt() {
      return state.subtitles.slice().sort(function (a, b) { return a.start - b.start; }).map(function (s, i) {
        return (i + 1) + "\r\n" + fmtTime(s.start) + " --> " + fmtTime(s.end) + "\r\n" + s.text.trim() + "\r\n";
      }).join("\r\n");
    }
    function makeVtt() {
      function vttTime(value) { return fmtTime(value).replace(",", "."); }
      return "WEBVTT\r\n\r\n" + state.subtitles.slice().sort(function (a, b) { return a.start - b.start; }).map(function (s) {
        return vttTime(s.start) + " --> " + vttTime(s.end) + "\r\n" + escapeVtt(s.text.trim()) + "\r\n";
      }).join("\r\n");
    }
    byId(root, "vtExportSrt").addEventListener("click", function () {
      downloadText(safeFileName(state.file && state.file.name) + ".id.srt", "\uFEFF" + makeSrt(), "application/x-subrip");
    });
    byId(root, "vtExportVtt").addEventListener("click", function () {
      downloadText(safeFileName(state.file && state.file.name) + ".id.vtt", makeVtt(), "text/vtt");
    });

    function drawSubtitles(canvasContext, width, height, time) {
      var current = state.subtitles.find(function (s) { return time >= s.start && time <= s.end; });
      if (!current || !current.text) return;
      var text = current.text.trim();
      var fontSize = Math.max(22, Math.round(width * 0.032));
      canvasContext.save();
      canvasContext.font = "700 " + fontSize + "px system-ui, sans-serif";
      canvasContext.textAlign = "center";
      canvasContext.textBaseline = "middle";
      var maxWidth = width * 0.88, words = text.split(/\s+/), lines = [], line = "";
      words.forEach(function (word) {
        var test = line ? line + " " + word : word;
        if (canvasContext.measureText(test).width > maxWidth && line) { lines.push(line); line = word; }
        else line = test;
      });
      if (line) lines.push(line);
      if (lines.length > 3) lines = lines.slice(0, 3);
      var lineHeight = fontSize * 1.25, padX = fontSize * 0.55, padY = fontSize * 0.28;
      var blockHeight = lines.length * lineHeight + padY * 2;
      var bottom = height * 0.07;
      lines.forEach(function (part, index) {
        var y = height - bottom - blockHeight + padY + lineHeight * (index + 0.5);
        var w = Math.min(maxWidth + padX * 2, canvasContext.measureText(part).width + padX * 2);
        canvasContext.fillStyle = "rgba(0,0,0,.68)";
        canvasContext.fillRect((width - w) / 2, y - lineHeight * 0.48 - padY * 0.2, w, lineHeight + padY * 0.4);
        canvasContext.fillStyle = "#ffffff";
        canvasContext.shadowColor = "#000000";
        canvasContext.shadowBlur = 2;
        canvasContext.fillText(part, width / 2, y, maxWidth);
      });
      canvasContext.restore();
    }

    function stopExportResources() {
      if (state.exportCanvasFrame) cancelAnimationFrame(state.exportCanvasFrame);
      state.exportCanvasFrame = 0;
      if (state.exportRecorder && state.exportRecorder.state !== "inactive") {
        state.exportCancelled = true;
        try { state.exportRecorder.stop(); } catch (e) {}
      }
      state.exporting = false;
      setJobButtons();
    }

    async function exportMp4() {
      if (!state.media || state.mediaKind !== "video" || !state.subtitles.length) return;
      if (!global.MediaRecorder || !global.HTMLCanvasElement || !HTMLCanvasElement.prototype.captureStream) {
        status("vtExportStatus", "Browser ini belum mendukung captureStream + MediaRecorder untuk ekspor video lokal. SRT/VTT tetap dapat diekspor.", "error");
        return;
      }
      var supported = [
        'video/mp4;codecs="avc1.42E01E,mp4a.40.2"',
        'video/mp4;codecs=avc1',
        "video/mp4"
      ].find(function (mime) { try { return MediaRecorder.isTypeSupported(mime); } catch (e) { return false; } });
      if (!supported) {
        status("vtExportStatus", "Safari/browser ini tidak melaporkan dukungan MediaRecorder MP4. Tidak dibuatkan file dengan ekstensi palsu; gunakan ekspor SRT/VTT.", "error");
        return;
      }
      if (state.file.size > 120 * 1024 * 1024 || (state.media.duration || 0) > 900) {
        var proceed = global.confirm("Ukuran/durasi sumber cukup besar. Ekspor MP4 dirakit di memori dan dapat gagal pada iPhone/Android karena batas RAM. Lanjutkan dengan risiko tersebut?");
        if (!proceed) return;
      }
      var video = state.media;
      var originalControls = video.controls;
      var width = video.videoWidth, height = video.videoHeight;
      if (!width || !height) { status("vtExportStatus", "Resolusi video belum terbaca.", "error"); return; }
      var canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      var ctx2d = canvas.getContext("2d", { alpha: false });
      if (!ctx2d) { status("vtExportStatus", "Canvas 2D tidak tersedia.", "error"); return; }
      var ctxAudio;
      try { ctxAudio = ensureMediaGraph(); await ctxAudio.resume(); }
      catch (error) { status("vtExportStatus", "Audio asli tidak dapat disiapkan: " + error.message, "error"); return; }
      var videoStream = canvas.captureStream(30);
      var tracks = videoStream.getVideoTracks().slice();
      if (state.streamDestination && state.streamDestination.stream) {
        state.streamDestination.stream.getAudioTracks().forEach(function (track) { tracks.push(track); });
      }
      var combined = new MediaStream(tracks);
      state.exportChunks = [];
      state.exportCancelled = false;
      state.exportCanvas = canvas;
      var bitrate = width * height >= 3840 * 2160 ? 22000000 : width * height >= 1920 * 1080 ? 12000000 : 8000000;
      var recorder;
      try { recorder = new MediaRecorder(combined, { mimeType: supported, videoBitsPerSecond: bitrate, audioBitsPerSecond: 192000 }); }
      catch (error) { status("vtExportStatus", "MediaRecorder tidak dapat dimulai: " + error.message, "error"); tracks.forEach(function (t) { t.stop(); }); return; }
      state.exportRecorder = recorder;
      state.exporting = true;
      video.controls = false;
      setJobButtons();
      status("vtExportStatus", "Merekam frame video dan subtitle ke MP4 lokal. Jangan pindah tab atau menutup Safari.");
      progress("vtJobProgress", 0);
      var draw = function () {
        if (!state.exporting) return;
        try {
          ctx2d.drawImage(video, 0, 0, width, height);
          drawSubtitles(ctx2d, width, height, video.currentTime || 0);
          progress("vtJobProgress", video.duration > 0 ? video.currentTime / video.duration * 100 : 0);
        } catch (error) {}
        if (!video.ended && state.exporting) state.exportCanvasFrame = requestAnimationFrame(draw);
      };
      recorder.ondataavailable = function (event) { if (event.data && event.data.size) state.exportChunks.push(event.data); };
      recorder.onerror = function (event) {
        status("vtExportStatus", "Ekspor MP4 gagal: " + (event.error && event.error.message || "kesalahan MediaRecorder"), "error");
        stopExportResources();
      };
      recorder.onstop = function () {
        if (state.exportCanvasFrame) cancelAnimationFrame(state.exportCanvasFrame);
        tracks.forEach(function (track) { try { track.stop(); } catch (e) {} });
        if (state.exportCancelled) {
          state.exportChunks = [];
          state.exporting = false;
          state.exportRecorder = null;
          video.controls = originalControls;
          setJobButtons();
          return;
        }
        var blob = new Blob(state.exportChunks, { type: supported.split(";")[0] || "video/mp4" });
        state.exportChunks = [];
        state.exporting = false;
        state.exportRecorder = null;
        video.controls = originalControls;
        setJobButtons();
        if (!blob.size) {
          status("vtExportStatus", "Browser tidak menghasilkan data MP4. Gunakan SRT/VTT.", "error");
          return;
        }
        var url = URL.createObjectURL(blob);
        var anchor = document.createElement("a");
        anchor.href = url; anchor.download = safeFileName(state.file.name) + ".id.mp4";
        document.body.appendChild(anchor); anchor.click(); anchor.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
        status("vtExportStatus", "File MP4 siap diunduh: " + humanBytes(blob.size) + ". Audio sumber dipertahankan dan dienkode ulang oleh browser; subtitle dibakar pada frame video.", "success");
        progress("vtJobProgress", 100);
        if (video.paused || video.ended) video.currentTime = 0;
      };
      try {
        if (video.ended || video.currentTime > 0) video.currentTime = 0;
        await video.play();
        draw();
        recorder.start(1000);
        video.addEventListener("ended", function onEnded() {
          video.removeEventListener("ended", onEnded);
          if (recorder.state !== "inactive") recorder.stop();
        }, { once: true });
      } catch (error) {
        video.controls = originalControls;
        status("vtExportStatus", "Tidak dapat mulai ekspor. Tekan tombol lagi setelah interaksi pengguna: " + error.message, "error");
        stopExportResources();
      }
    }
    byId(root, "vtExportMp4").addEventListener("click", exportMp4);

    setJobButtons();
    renderSubtitles();
    global.addEventListener("pagehide", function () {
      try { if (state.media) state.media.pause(); } catch (e) {}
      stopTranscription(true);
      stopExportResources();
      if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
      clearMediaGraph();
    }, { once: true });
  }

  global.VideoTranslatorApp = { mount: mount, version: "1.0.0" };
})(window);

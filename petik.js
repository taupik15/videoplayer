/* Petik bridge for VideoPlayer v10.23.6 (YouTube Cobalt fallback, custom endpoints, generic web & download retry).
 * Public-media import only. No account cookies, credentials or private-link bypass.
 */
(function (root) {
  "use strict";

  var API = {
    social: [
      "https://petik-universal-api-masx.onrender.com",
      "https://petik-universal-api-0bsc.onrender.com"
    ],
    youtube: [
      "https://petik-universal-api-i3u5.onrender.com",
      "https://petik-universal-api-wnjn.onrender.com"
    ]
  };
  // Cobalt digunakan untuk preview dan fallback ekstraksi audio-only.
  // Video penuh diambil dari API Petik hanya setelah pengguna menekan Unduh Video,
  // lalu dialirkan ke penyimpanan sementara privat browser untuk remux lokal.
  var COBALT_PREVIEW_APIS = [
    "https://rue-cobalt.xenon.zone",
    "https://cobaltapi.cjs.nz"
  ];
  var CUSTOM_EP_KEY = "videoplayer-v10-petik-endpoints-v1";

  function sanitizeEndpointUrl(raw) {
    var s = String(raw || "").trim();
    if (!s) return "";
    if (!/^https?:\/\//i.test(s)) s = "https://" + s;
    try {
      var u = new URL(s);
      if (u.protocol !== "https:" || !u.hostname || u.username || u.password) return "";
      return u.origin + u.pathname.replace(/\/+$/, "");
    } catch (e) { return ""; }
  }

  function getCustomEndpoints() {
    var out = { youtubeApi: "", cobaltApi: "" };
    try {
      var raw = localStorage.getItem(CUSTOM_EP_KEY);
      if (!raw) return out;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        out.youtubeApi = sanitizeEndpointUrl(parsed.youtubeApi);
        out.cobaltApi = sanitizeEndpointUrl(parsed.cobaltApi);
      }
    } catch (e) {}
    return out;
  }

  function setCustomEndpoints(cfg) {
    cfg = cfg || {};
    var next = {
      youtubeApi: sanitizeEndpointUrl(cfg.youtubeApi),
      cobaltApi: sanitizeEndpointUrl(cfg.cobaltApi)
    };
    try {
      if (!next.youtubeApi && !next.cobaltApi) localStorage.removeItem(CUSTOM_EP_KEY);
      else localStorage.setItem(CUSTOM_EP_KEY, JSON.stringify(next));
    } catch (e) {}
    clearHealthCache();
    return next;
  }

  function getCobaltEndpoints() {
    var custom = getCustomEndpoints().cobaltApi;
    var list = [];
    if (custom) list.push(custom);
    COBALT_PREVIEW_APIS.forEach(function (u) {
      if (list.indexOf(u) < 0) list.push(u);
    });
    return list;
  }

  function getApiBases(role) {
    var baseList = (role === "youtube" ? API.youtube : API.social).slice();
    if (role === "youtube") {
      var custom = getCustomEndpoints().youtubeApi;
      if (custom && baseList.indexOf(custom) < 0) baseList.unshift(custom);
    }
    return baseList;
  }

  var HOSTS = {
    youtube: ["youtube.com", "youtu.be", "youtube-nocookie.com"],
    instagram: ["instagram.com"],
    facebook: ["facebook.com", "fb.watch"],
    tiktok: ["tiktok.com"],
    twitter: ["x.com", "twitter.com"],
    reddit: ["reddit.com", "redd.it"],
    vimeo: ["vimeo.com"],
    pinterest: ["pinterest.com", "pin.it"],
    soundcloud: ["soundcloud.com"],
    telegram: ["t.me", "telegram.me"],
    threads: ["threads.net", "threads.com"],
    snapchat: ["snapchat.com"],
    dailymotion: ["dailymotion.com", "dai.ly"],
    linkedin: ["linkedin.com", "lnkd.in"],
    twitch: ["twitch.tv", "clips.twitch.tv"],
    bluesky: ["bsky.app"],
    bilibili: ["bilibili.com", "b23.tv", "bilibili.tv"],
    streamable: ["streamable.com"],
    spotify: ["spotify.com", "spotify.link"],
    apple: ["music.apple.com", "itunes.apple.com", "apple.co"]
  };
  var MUSIC_ONLY = { spotify: true, apple: true, soundcloud: true };
  var healthCache = Object.create(null);
  var HEALTH_TTL = 45000;
  var REQUEST_TIMEOUT = 90000;

  function hostMatches(host, domain) {
    return host === domain || host.slice(-(domain.length + 1)) === "." + domain;
  }

  var BLOCKED_WEB_SUFFIXES = [
    ".localhost", ".local", ".internal", ".localdomain",
    ".home.arpa", ".arpa", ".lan", ".corp", ".intranet", ".test"
  ];

  function isNonPublicIpHost(host) {
    var h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
    if (!h) return true;
    if (h.indexOf(":") >= 0) {
      /* IPv6 literal: block loopback, link-local, unique-local, unspecified, mapped IPv4 */
      if (h === "::" || h === "::1" || h.indexOf("::ffff:") === 0) return true;
      if (/^(fe[89ab]|fc|fd|ff|0*:0*:0*:0*:0*:0*:0*:0*1?$)/i.test(h)) return true;
      return false;
    }
    var m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return false;
    var a = +m[1], b = +m[2], c = +m[3], d = +m[4];
    if (a > 255 || b > 255 || c > 255 || d > 255) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  function validateGenericWebUrl(parsed) {
    if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
      throw new Error("Tautan web umum hanya mendukung port standar HTTP/HTTPS (80/443).");
    }
    var rawHost = parsed.hostname.toLowerCase().replace(/\.+$/, "");
    if (!rawHost || rawHost === "localhost" || BLOCKED_WEB_SUFFIXES.some(function (suf) { return rawHost.slice(-suf.length) === suf; })) {
      throw new Error("Alamat lokal/internal tidak diperbolehkan.");
    }
    var unbracketed = rawHost.replace(/^\[|\]$/g, "");
    var isIpLiteral = /^\d{1,3}(\.\d{1,3}){3}$/.test(unbracketed) || unbracketed.indexOf(":") >= 0;
    if (isIpLiteral) {
      if (isNonPublicIpHost(unbracketed)) throw new Error("Alamat IP privat, lokal, atau khusus tidak diperbolehkan.");
      return;
    }
    if (rawHost.indexOf(".") < 0 || rawHost.split(".").some(function (lbl) { return !lbl || lbl.length > 63; })) {
      throw new Error("Nama domain tautan web tidak valid.");
    }
  }

  function unwrapShareAndGoogleUrl(raw) {
    var text = String(raw || "").trim().replace(/^['"]+|['"]+$/g, "");
    if (!text) return "";
    if (!/^https?:\/\//i.test(text)) {
      var m = text.match(/https?:\/\/[^\s<>"']+/i);
      if (m) text = m[0].replace(/[.,;:!?)\]}"']+$/, "");
    }
    for (var step = 0; step < 2; step++) {
      if (!/^https?:\/\//i.test(text)) break;
      var p;
      try { p = new URL(text); } catch (e) { break; }
      var h = p.hostname.toLowerCase().replace(/\.+$/, "");
      if (!/^(?:[a-z0-9-]+\.)*google\.[a-z.]{2,10}$/.test(h)) break;
      var target = "";
      ["q", "url", "u", "uddg"].some(function (k) {
        var v = (p.searchParams.get(k) || "").trim();
        if (/^https?:\/\//i.test(v)) { target = v; return true; }
        return false;
      });
      if (!target && p.pathname.indexOf("/amp/s/") === 0) {
        var rest = p.pathname.slice(7).replace(/^\/+/, "");
        if (rest) target = "https://" + rest + (p.search || "");
      } else if (!target && p.pathname.indexOf("/amp/") === 0) {
        var rest2 = p.pathname.slice(5).replace(/^\/+/, "");
        if (rest2 && rest2.split("/")[0].indexOf(".") > 0) target = "https://" + rest2 + (p.search || "");
      }
      if (!target) break;
      text = target;
    }
    return text;
  }

  function normaliseUrl(raw) {
    var value = unwrapShareAndGoogleUrl(raw);
    if (!value) throw new Error("Masukkan tautan video terlebih dahulu.");
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) && !/^https?:\/\//i.test(value)) {
      throw new Error("Hanya tautan HTTP/HTTPS yang didukung.");
    }
    if (!/^https?:\/\//i.test(value)) value = "https://" + value;
    var parsed;
    try { parsed = new URL(value); } catch (e) { throw new Error("Format tautan tidak valid."); }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Hanya tautan HTTP/HTTPS yang didukung.");
    if (parsed.username || parsed.password) throw new Error("Tautan yang berisi username/password tidak diterima.");
    var host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    var platform = null;
    Object.keys(HOSTS).some(function (name) {
      if (HOSTS[name].some(function (domain) { return hostMatches(host, domain); })) {
        platform = name;
        return true;
      }
      return false;
    });
    if (!platform) {
      validateGenericWebUrl(parsed);
      platform = "web";
    }
    return { url: parsed.href, host: host, platform: platform, role: platform === "youtube" ? "youtube" : "social" };
  }

  function timeoutController(parent, ms) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(new Error("Permintaan melewati batas waktu.")); }, ms || REQUEST_TIMEOUT);
    var onAbort = function () { controller.abort(parent && parent.reason); };
    if (parent) {
      if (parent.aborted) onAbort();
      else parent.addEventListener("abort", onAbort, { once: true });
    }
    return {
      signal: controller.signal,
      done: function () {
        clearTimeout(timer);
        if (parent) parent.removeEventListener("abort", onAbort);
      }
    };
  }

  async function readJsonResponse(response) {
    var body;
    try { body = await response.json(); }
    catch (e) { throw new Error("API Petik mengirim respons yang tidak dapat dibaca (HTTP " + response.status + ")."); }
    if (!response.ok) {
      var message = body && body.error && body.error.context && body.error.context.message;
      if (!message && body && body.error && typeof body.error === "string") message = body.error;
      throw new Error(message || "Petik gagal memproses tautan (HTTP " + response.status + ").");
    }
    return body;
  }

  async function getHealth(base, role, signal) {
    var cached = healthCache[base];
    if (cached && Date.now() - cached.at < HEALTH_TTL && cached.data && (cached.data.role === role || cached.data.role === "all")) return cached.data;
    var timeout = timeoutController(signal, 90000);
    try {
      var response = await fetch(base + "/health", {
        method: "GET", mode: "cors", credentials: "omit", cache: "no-store", signal: timeout.signal,
        headers: { "Accept": "application/json" }
      });
      var data = await readJsonResponse(response);
      if (data.role !== role && data.role !== "all") throw new Error("API Petik yang terhubung memiliki role '" + (data.role || "tidak diketahui") + "', seharusnya '" + role + "'.");
      if (!Array.isArray(data.services)) throw new Error("Respons health Petik tidak berisi daftar layanan.");
      healthCache[base] = { at: Date.now(), data: data };
      return data;
    } finally { timeout.done(); }
  }

  function truncateText(text, max) {
    var s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    if (!max || s.length <= max) return s;
    var cut = s.slice(0, max - 1).replace(/\s+\S*$/, "").replace(/[.,;:\-–—(]+$/, "").trim();
    return (cut || s.slice(0, max - 1).trim()) + "…";
  }

  function humanizeError(raw, fallbackMsg) {
    var s = String((raw && raw.message) || raw || "").replace(/\s+/g, " ").trim();
    if (!s) return fallbackMsg || "Gagal memproses tautan.";
    if (/error\.api\.youtube\.login|sign in to confirm|anti-bot|pemeriksaan anti-bot|bot-check/i.test(s)) {
      return "YouTube sedang membatasi unduhan otomatis lewat pemeriksaan login/anti-bot. Coba lagi beberapa menit lagi atau unggah berkas lewat tab File Lokal.";
    }
    if (/error\.api\.youtube\.decipher/i.test(s)) {
      return "Server cadangan belum dapat membaca stream YouTube untuk video ini. Coba lagi nanti atau gunakan tab File Lokal.";
    }
    if (/error\.api\.youtube\.restricted|age.?restricted|members?.only|private video/i.test(s)) {
      return "Video YouTube ini dibatasi (login, usia, atau privat) sehingga tidak dapat diambil secara publik.";
    }
    if (/error\.api\.rate\.limit|too many requests|HTTP\s*429/i.test(s)) {
      return "Terlalu banyak permintaan ke server saat ini (batas laju). Tunggu sebentar lalu coba lagi.";
    }
    if (/error\.api\.content\.video\.unavailable|video unavailable|tidak tersedia/i.test(s)) {
      return "Video tidak tersedia atau sudah dihapus dari sumbernya.";
    }
    if (/error\.api\.fetch\.(fail|empty|critical)/i.test(s)) {
      return "Server gagal mengambil data media dari sumber tautan. Pastikan tautan publik dan valid.";
    }
    if (/\[object Object\]/i.test(s)) {
      return fallbackMsg || "Server mengembalikan respons galat yang tidak dikenali.";
    }
    return truncateText(s, 220);
  }

  function isDegradedHealth(health) {
    var cap = health && health.requestCapacity;
    if (!cap || typeof cap !== "object") return false;
    var state = String(cap.capacityState || "").toLowerCase();
    if (state === "high_memory" || state === "busy") return true;
    if (typeof cap.downloadSlotsAvailable === "number" && cap.downloadSlotsAvailable <= 0) return true;
    return false;
  }

  async function resolveApi(route, signal) {
    var bases = getApiBases(route.role);
    var failures = [];
    var degradedFallback = null;
    for (var i = 0; i < bases.length; i++) {
      try {
        var health = await getHealth(bases[i], route.role, signal);
        if (health.services.indexOf(route.platform) < 0) {
          if (route.platform === "web") {
            throw new Error("Layanan Petik saat ini belum mengaktifkan ekstraktor halaman web umum.");
          }
          throw new Error("API Petik aktif belum mencantumkan layanan " + route.platform + ".");
        }
        var candidate = { base: bases[i], role: route.role, health: health };
        if (isDegradedHealth(health) && i < bases.length - 1) {
          if (!degradedFallback) degradedFallback = candidate;
          continue;
        }
        return candidate;
      } catch (e) {
        if (signal && signal.aborted) throw e;
        failures.push(e.message || String(e));
      }
    }
    if (degradedFallback) return degradedFallback;
    throw new Error("API Petik " + route.role + " belum dapat dipastikan aktif. " + failures.join(" | "));
  }

  function validateVideoInspection(data) {
    if (!data || data.success !== true || data.status !== "ready") {
      var msg = data && data.error && data.error.context && data.error.context.message;
      throw new Error(msg || "Petik tidak menemukan video publik yang siap diimpor.");
    }
    var items = Array.isArray(data.mediaItems) ? data.mediaItems : [];
    if (items.length > 1) throw new Error("Tautan ini berisi beberapa media dalam satu carousel/postingan. Impor carousel belum diaktifkan pada tahap ini; pilih tautan yang berisi satu video.");
    if (items.length === 1 && String(items[0].type || "").toLowerCase() !== "video") {
      throw new Error("Media pada tautan ini bukan video tunggal. VideoPlayer membutuhkan satu video sebagai sumber.");
    }
    if (MUSIC_ONLY[data.service]) throw new Error("Tautan katalog musik hanya menyediakan metadata atau preview resmi, bukan file video penuh.");
    var counts = data.mediaCounts || {};
    if (!items.length && (+counts.photos || 0) > 0 && !(+counts.videos)) {
      throw new Error("Tautan ini hanya berisi foto, bukan video.");
    }
    var videos = Array.isArray(data.videoOptions) ? data.videoOptions.length : 0;
    var hasVideo = (items.length === 1 && String(items[0].type || "").toLowerCase() === "video")
      || videos > 0 || !!(data.directUrls && data.directUrls.video)
      || ((+counts.videos || 0) > 0);
    if (!hasVideo) throw new Error("Petik tidak menemukan satu video yang dapat diunduh dari tautan ini.");
    return data;
  }

  async function fetchYoutubeOembed(url, parentSignal) {
    var timeout = timeoutController(parentSignal, 8000);
    try {
      var ep = "https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(url);
      var r = await fetch(ep, { method: "GET", mode: "cors", credentials: "omit", cache: "no-store", signal: timeout.signal });
      if (!r.ok) return null;
      var j = await r.json();
      if (!j || typeof j !== "object") return null;
      return { title: String(j.title || "").trim(), author: String(j.author_name || "").trim() };
    } catch (e) { return null; }
    finally { timeout.done(); }
  }

  async function inspectViaCobalt(route, options, primaryError) {
    var endpoints = getCobaltEndpoints();
    var cobaltFailures = [];
    var chosenIndex = -1, chosenBase = "";
    for (var i = 0; i < endpoints.length; i++) {
      if (options.signal && options.signal.aborted) throw new Error("Pemeriksaan tautan dibatalkan.");
      var base = endpoints[i];
      var timeout = timeoutController(options.signal || null, 15000);
      try {
        var r = await fetch(base + "/", {
          method: "GET", mode: "cors", credentials: "omit", cache: "no-store",
          headers: { "Accept": "application/json" }, signal: timeout.signal
        });
        if (!r.ok) throw new Error("HTTP " + r.status);
        var j = await r.json();
        var services = j && j.cobalt && j.cobalt.services;
        if (!j || (!j.cobalt && !Array.isArray(services))) throw new Error("Bukan endpoint Cobalt");
        if (Array.isArray(services) && !services.some(function (s) { return String(s).toLowerCase() === cobaltServiceName(route.platform); })) {
          throw new Error("Tidak mendukung " + route.platform);
        }
        chosenIndex = i;
        chosenBase = base;
        break;
      } catch (ce) {
        cobaltFailures.push("Cobalt " + (i + 1) + ": " + truncateText((ce && ce.message) || ce, 100));
      } finally { timeout.done(); }
    }
    if (chosenIndex < 0) {
      throw new Error(humanizeError(primaryError, "API Petik gagal")
        + " | Fallback Cobalt juga tidak tersedia (" + cobaltFailures.join("; ") + ").");
    }
    var meta = route.platform === "youtube" ? await fetchYoutubeOembed(route.url, options.signal) : null;
    var title = (meta && meta.title) || ("Video " + route.platform.toUpperCase());
    var author = (meta && meta.author) || "";
    return {
      route: route,
      fallbackMode: "cobalt",
      cobaltServerIndex: chosenIndex,
      primaryError: humanizeError(primaryError, ""),
      api: { base: chosenBase, health: { version: "Cobalt Fallback", role: route.role } },
      data: {
        success: true,
        status: "ready",
        service: route.platform,
        title: title,
        author: author,
        videoOptions: [
          { quality: "max", label: "Terbaik tersedia (Cobalt)" },
          { quality: "1080", label: "1080p" },
          { quality: "720", label: "720p" },
          { quality: "480", label: "480p" }
        ]
      },
      inspectedAt: Date.now()
    };
  }

  async function inspect(raw, options) {
    options = options || {};
    var route = normaliseUrl(raw);
    if (MUSIC_ONLY[route.platform]) throw new Error("Spotify, Apple Music, dan SoundCloud bukan sumber video yang dapat diimpor di sini.");
    try {
      var api = await resolveApi(route, options.signal);
      var timeout = timeoutController(options.signal, REQUEST_TIMEOUT);
      try {
        var response = await fetch(api.base + "/api/inspect", {
          method: "POST", mode: "cors", credentials: "omit", cache: "no-store", signal: timeout.signal,
          headers: { "Accept": "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({ url: route.url })
        });
        var data = await readJsonResponse(response);
        validateVideoInspection(data);
        var durationLimit = (api.health.downloadLimits && api.health.downloadLimits.maxDurationSeconds) || api.health.durationLimit;
        if (durationLimit && Number(data.duration) > durationLimit) {
          throw new Error("Durasi video melebihi batas API Petik (" + Math.round(durationLimit / 60) + " menit).");
        }
        return { route: route, api: api, data: data, inspectedAt: Date.now() };
      } finally { timeout.done(); }
    } catch (primaryError) {
      if (options.signal && options.signal.aborted) throw primaryError;
      var msg = String((primaryError && primaryError.message) || primaryError || "");
      /* Web umum tidak didukung Cobalt; langsung tampilkan pesan dari backend Petik. */
      if (route.platform === "web") throw primaryError;
      /* Jangan fallback jika video memang bukan video tunggal / terlalu panjang / hanya foto. */
      if (/carousel|bukan video tunggal|hanya berisi foto|melebihi batas API Petik/i.test(msg)) throw primaryError;
      if (typeof options.onFallback === "function") {
        try { options.onFallback(msg); } catch (e) {}
      }
      return await inspectViaCobalt(route, options, primaryError);
    }
  }

  async function responseError(response) {
    var text = "";
    try {
      var body = await response.json();
      text = body && body.error && body.error.context && body.error.context.message;
      if (!text && body && body.error) text = typeof body.error === "string" ? body.error : JSON.stringify(body.error);
    } catch (e) {}
    return new Error(text || "Petik gagal menyiapkan video penuh (HTTP " + response.status + ").");
  }

  function filenameFromDisposition(value, fallback) {
    if (!value) return fallback;
    var utf = value.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
    if (utf) { try { return decodeURIComponent(utf[1].replace(/^"|"$/g, "")); } catch (e) {} }
    var plain = value.match(/filename\s*=\s*(?:"([^"]+)"|([^;]+))/i);
    return plain ? (plain[1] || plain[2]).trim() : fallback;
  }

  function mobileLikeDevice() {
    var ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
    return /iPhone|iPad|iPod|Android/i.test(ua);
  }

  async function createTemporaryVideoSink(filename) {
    if (typeof navigator === "undefined" || !navigator.storage || typeof navigator.storage.getDirectory !== "function") return null;
    var rootDir = await navigator.storage.getDirectory();
    if (!rootDir || typeof rootDir.getDirectoryHandle !== "function") return null;
    var dir = await rootDir.getDirectoryHandle("videoplayer-tmp", { create: true });
    var ext = ((String(filename || "video.mp4").match(/\.([a-z0-9]{2,5})$/i) || [])[1] || "mp4").toLowerCase();
    var name = "source-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10) + "." + ext;
    var handle = await dir.getFileHandle(name, { create: true });
    /* Older Safari versions expose OPFS directory handles but not writable file streams. */
    if (!handle || typeof handle.createWritable !== "function") {
      try { await dir.removeEntry(name); } catch (e) {}
      return null;
    }
    var writable = await handle.createWritable({ keepExistingData: false });
    return { directory: "videoplayer-tmp", name: name, handle: handle, writable: writable };
  }

  async function removeTemporaryFile(temp) {
    if (!temp || temp.directory !== "videoplayer-tmp" || !temp.name) return false;
    try {
      if (typeof navigator === "undefined" || !navigator.storage || typeof navigator.storage.getDirectory !== "function") return false;
      var rootDir = await navigator.storage.getDirectory();
      var dir = await rootDir.getDirectoryHandle("videoplayer-tmp", { create: false });
      await dir.removeEntry(temp.name);
      return true;
    } catch (e) { return false; }
  }

  async function cleanupOrphanTempFiles() {
    try {
      if (typeof navigator === "undefined" || !navigator.storage || typeof navigator.storage.getDirectory !== "function") return 0;
      var rootDir = await navigator.storage.getDirectory();
      if (!rootDir || typeof rootDir.removeEntry !== "function") return 0;
      await rootDir.removeEntry("videoplayer-tmp", { recursive: true });
      return 1;
    } catch (e) { return 0; }
  }

  async function downloadPetikMedia(inspection, options, mode) {
    options = options || {};
    mode = mode === "audio" ? "audio" : "video";
    if (!inspection || !inspection.api || !inspection.route || !inspection.data) throw new Error("Periksa tautan media terlebih dahulu.");
    var signal = options.signal;
    var maxMB = Number(inspection.api.health.maxFileMB || (inspection.api.health.downloadLimits && inspection.api.health.downloadLimits.maxFileMB) || 0);
    var apiMaxBytes = maxMB > 0 ? maxMB * 1024 * 1024 : 0;
    var requestedMax = options.maxBytes > 0 ? options.maxBytes : (mode === "audio" ? 250 : 0) * 1024 * 1024;
    var maxBytes = requestedMax && apiMaxBytes ? Math.min(requestedMax, apiMaxBytes) : (requestedMax || apiMaxBytes);
    var timeout = timeoutController(signal, options.timeoutMs || (mode === "audio" ? 3 : 20) * 60 * 1000);
    var sink = null, chunks = [], loaded = 0, closed = false;
    try {
      if (typeof options.onProgress === "function") options.onProgress({ stage: "request", mode: mode, loaded: 0, total: 0, percent: null });
      var payload = {
        url: inspection.route.url,
        mode: mode,
        quality: mode === "audio" ? "best" : (options.quality || "max"),
        format: mode === "audio" ? (options.format || "original") : "original",
        audioQuality: mode === "audio" ? (options.audioQuality || "best") : "best"
      };
      var candidateBases = [inspection.api.base];
      var poolBases = getApiBases(inspection.route.role);
      for (var bi = 0; bi < poolBases.length; bi++) {
        if (candidateBases.indexOf(poolBases[bi]) < 0) candidateBases.push(poolBases[bi]);
      }
      var activeBase = inspection.api.base;
      var response = null;
      var lastFetchErr = null;
      var failoverStatuses = [408, 425, 429, 500, 502, 503, 504];
      var retryableStatuses = inspection.route.platform === "youtube"
        ? [408, 425, 500, 502, 503, 504]
        : [408, 425, 429, 500, 502, 503, 504];
      for (var serverIdx = 0; serverIdx < candidateBases.length; serverIdx++) {
        activeBase = candidateBases[serverIdx];
        var maxAttempts = candidateBases.length > 1 ? 1 : 2;
        response = null;
        lastFetchErr = null;
        for (var attempt = 1; attempt <= maxAttempts; attempt++) {
          try {
            response = await fetch(activeBase + "/api/download", {
              method: "POST", mode: "cors", credentials: "omit", cache: "no-store", signal: timeout.signal,
              headers: { "Accept": "application/json", "Content-Type": "application/json" },
              body: JSON.stringify(payload)
            });
          } catch (netErr) {
            if (timeout.signal && timeout.signal.aborted) throw netErr;
            lastFetchErr = netErr;
            break;
          }
          if (response.ok || retryableStatuses.indexOf(response.status) < 0 || attempt === maxAttempts) break;
          await new Promise(function (resolve, reject) {
            if (timeout.signal && timeout.signal.aborted) { reject(timeout.signal.reason || new Error("Dibatalkan.")); return; }
            var t = setTimeout(function () {
              if (timeout.signal) timeout.signal.removeEventListener("abort", onAb);
              resolve();
            }, 1200);
            function onAb() { clearTimeout(t); reject(timeout.signal.reason || new Error("Dibatalkan.")); }
            if (timeout.signal) timeout.signal.addEventListener("abort", onAb, { once: true });
          });
        }
        if (response && response.ok) break;
        var shouldFailover = serverIdx < candidateBases.length - 1 && (
          lastFetchErr || (response && failoverStatuses.indexOf(response.status) >= 0)
        );
        if (shouldFailover) {
          delete healthCache[inspection.route.role + ":" + activeBase];
          continue;
        }
        break;
      }
      if (!response && lastFetchErr) throw lastFetchErr;
      var task = await readJsonResponse(response);
      if (task.status !== "tunnel" || typeof task.url !== "string") {
        throw new Error("API Petik tidak mengembalikan tautan file " + (mode === "audio" ? "audio" : "video") + " yang valid.");
      }
      if (task.streamed === true && mode === "video" && options.useTemporaryStorage !== false) {
        var streamCap = Number(task.maxBytes || 0);
        if (streamCap > 0) {
          maxBytes = requestedMax > 0 ? Math.min(requestedMax, streamCap) : streamCap;
        } else if (!requestedMax) {
          maxBytes = 2048 * 1024 * 1024;
        }
      }
      var fileUrl;
      try { fileUrl = new URL(task.url); } catch (e) { throw new Error("Tautan sementara dari Petik tidak valid."); }
      var baseOrigin = new URL(activeBase).origin;
      if (fileUrl.protocol !== "https:" || fileUrl.origin !== baseOrigin || !/^\/api\/file\/[A-Za-z0-9_-]+$/.test(fileUrl.pathname)) {
        throw new Error("Alamat file sementara Petik tidak cocok dengan server yang dipakai. Impor dihentikan demi keamanan.");
      }
      if (typeof options.onProgress === "function") options.onProgress({ stage: "download", mode: mode, loaded: 0, total: 0, percent: null });
      var accept = mode === "audio" ? "audio/*,application/octet-stream" : "video/mp4,video/quicktime,video/*,application/octet-stream";
      var fileResponse = await fetch(fileUrl.href, {
        method: "GET", mode: "cors", credentials: "omit", cache: "no-store", redirect: "error", signal: timeout.signal,
        headers: { "Accept": accept }
      });
      if (!fileResponse.ok) throw await responseError(fileResponse);
      var total = Number(fileResponse.headers.get("Content-Length") || 0);
      if (maxBytes && total > maxBytes) throw new Error("Ukuran " + (mode === "audio" ? "audio" : "video") + " melampaui batas API Petik " + Math.round(maxBytes / 1048576) + " MB.");
      var headerType = String(fileResponse.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
      var fallbackName = task.filename || ((inspection.data.title || (mode === "audio" ? "audio" : "video")).replace(/[\\/:*?"<>|]+/g, "_") + (mode === "audio" ? ".m4a" : ".mp4"));
      var filename = filenameFromDisposition(fileResponse.headers.get("Content-Disposition"), fallbackName);
      filename = String(filename || fallbackName).replace(/[\\/\r\n]+/g, "_").trim() || fallbackName;
      var ext = ((filename.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || "").toLowerCase();
      var inferredAudioType = ({ mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/ogg", flac: "audio/flac", webm: "audio/webm" })[ext] || "audio/mpeg";
      var type = headerType && headerType !== "application/octet-stream" ? headerType : (mode === "audio" ? inferredAudioType : "video/mp4");
      if (/application\/json|text\/html|^text\//i.test(type)) throw new Error("Petik mengirim jenis file yang tidak valid (server mengembalikan " + type + ").");
      if (mode === "audio" && type.indexOf("audio/") !== 0 && type !== "application/octet-stream") throw new Error("Petik tidak mengirim audio yang valid (server mengembalikan " + type + ").");
      if (mode === "video" && type.indexOf("video/") !== 0 && type !== "application/octet-stream") throw new Error("Petik tidak mengirim video yang valid (server mengembalikan " + type + ").");

      var streamToOpfs = mode === "video" && options.useTemporaryStorage !== false;
      if (streamToOpfs) {
        try { sink = await createTemporaryVideoSink(filename); }
        catch (storageError) {
          throw new Error("Penyimpanan sementara perangkat gagal disiapkan. Periksa ruang kosong browser/perangkat lalu coba lagi. Detail: " + (storageError && storageError.message || storageError));
        }
      }
      var memoryFallbackLimit = options.maxMemoryFallbackBytes > 0 ? options.maxMemoryFallbackBytes : (mobileLikeDevice() ? 96 : 256) * 1024 * 1024;
      if (mode === "video" && !sink && total > memoryFallbackLimit) {
        throw new Error("Browser ini tidak menyediakan penyimpanan sementara file besar. Video ini melebihi batas fallback memori " + Math.round(memoryFallbackLimit / 1048576) + " MB. Buka dengan browser yang mendukung penyimpanan lokal, atau gunakan File Manager.");
      }
      if (sink && total > 0 && typeof navigator !== "undefined" && navigator.storage && typeof navigator.storage.estimate === "function") {
        var storageEstimate = null;
        try { storageEstimate = await navigator.storage.estimate(); } catch (estimateError) {}
        if (storageEstimate && Number(storageEstimate.quota) > 0) {
          var freeBytes = Number(storageEstimate.quota) - Number(storageEstimate.usage || 0);
          if (freeBytes < total) throw new Error("Ruang penyimpanan sementara browser tidak cukup. Dibutuhkan sekitar " + Math.ceil(total / 1048576) + " MB, sedangkan ruang yang dilaporkan tersedia sekitar " + Math.max(0, Math.floor(freeBytes / 1048576)) + " MB.");
        }
      }
      if (sink && typeof options.onProgress === "function") options.onProgress({ stage: "storage", mode: mode, loaded: 0, total: total, percent: 0 });

      if (fileResponse.body && typeof fileResponse.body.getReader === "function") {
        var reader = fileResponse.body.getReader();
        try {
          while (true) {
            if (signal && signal.aborted) { try { await reader.cancel(); } catch (e) {} throw new Error(mode === "audio" ? "Pengambilan audio dibatalkan." : "Pengambilan video dibatalkan."); }
            var part = await reader.read();
            if (part.done) break;
            if (!part.value || !part.value.byteLength) continue;
            loaded += part.value.byteLength;
            if (maxBytes && loaded > maxBytes) { try { await reader.cancel(); } catch (e) {} throw new Error("Ukuran media melampaui batas API Petik " + Math.round(maxBytes / 1048576) + " MB."); }
            if (sink) await sink.writable.write(part.value);
            else {
              if (mode === "video" && loaded > memoryFallbackLimit) { try { await reader.cancel(); } catch (e) {} throw new Error("Video terlalu besar untuk fallback memori browser ini. Penyimpanan sementara lokal tidak tersedia."); }
              chunks.push(part.value);
            }
            if (typeof options.onProgress === "function") options.onProgress({ stage: sink ? "storage" : "download", mode: mode, loaded: loaded, total: total, percent: total > 0 ? Math.min(1, loaded / total) : null });
          }
        } finally { try { reader.releaseLock(); } catch (e) {} }
      } else {
        if (!total || (maxBytes && total > maxBytes)) throw new Error("Browser tidak menyediakan stream respons untuk mengambil media dengan aman. Pengambilan dihentikan tanpa membuat salinan Blob penuh.");
        if (mode === "video" && total > memoryFallbackLimit) throw new Error("Browser tidak menyediakan stream body untuk menyimpan video besar. Pengambilan dibatalkan agar tab tidak kehabisan memori.");
        var fallbackBlob = await fileResponse.blob();
        loaded = fallbackBlob.size;
        if (maxBytes && loaded > maxBytes) throw new Error("Ukuran media melampaui batas API Petik " + Math.round(maxBytes / 1048576) + " MB.");
        if (mode === "video" && loaded > memoryFallbackLimit) throw new Error("Browser tidak menyediakan stream penyimpanan untuk video besar; unduhan dibatalkan agar tab tidak kehabisan memori.");
        if (sink) await sink.writable.write(fallbackBlob);
        else chunks = [fallbackBlob];
      }
      if (!loaded) throw new Error("File " + (mode === "audio" ? "audio" : "video") + " dari Petik kosong.");

      var file, tempStorage = null;
      if (sink) {
        await sink.writable.close(); closed = true;
        file = await sink.handle.getFile();
        if (file.size !== loaded) throw new Error("Ukuran file sementara tidak cocok setelah pengambilan video.");
        tempStorage = { directory: sink.directory, name: sink.name };
      } else {
        var blob = new Blob(chunks, { type: type });
        chunks.length = 0;
        if (typeof File === "function") file = new File([blob], filename, { type: blob.type, lastModified: Date.now() });
        else { file = blob; try { Object.defineProperty(file, "name", { value: filename }); } catch (e) {} }
      }
      return { file: file, filename: filename, bytes: loaded, type: type, title: task.title || inspection.data.title || filename, platform: inspection.route.platform, apiBase: activeBase, mode: mode, tempStorage: tempStorage, storage: sink ? "opfs" : "memory" };
    } catch (error) {
      if (sink && !closed) { try { await sink.writable.abort(error); } catch (e) {} }
      if (sink) await removeTemporaryFile({ directory: sink.directory, name: sink.name });
      chunks.length = 0;
      throw error;
    } finally { timeout.done(); }
  }

  async function downloadVideo(inspection, options) {
    return await downloadPetikMedia(inspection, options, "video");
  }

  async function downloadAudio(inspection, options) {
    return await downloadPetikMedia(inspection, options, "audio");
  }

  function clearHealthCache() { healthCache = Object.create(null); }

  function safePreviewMediaUrl(value, base) {
    if (typeof value !== "string" || !value || value.length > 8192) return "";
    try {
      var parsed = new URL(value, base);
      var host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
      if (parsed.protocol !== "https:" || !host || parsed.username || parsed.password) return "";
      if (host === "localhost" || BLOCKED_WEB_SUFFIXES.some(function (suf) { return host.slice(-suf.length) === suf; })) return "";
      if (isNonPublicIpHost(host)) return "";
      return parsed.href;
    } catch (e) { return ""; }
  }

  function cobaltServiceName(platform) {
    var map = { twitter: "twitter", apple: "applemusic" };
    return map[platform] || platform;
  }

  async function cobaltPreview(raw, platform, serverIndex, options) {
    options = options || {};
    var route = normaliseUrl(raw);
    if (route.platform === "web") {
      throw new Error("Cobalt tidak mendukung halaman web umum.");
    }
    if (route.platform === "spotify" || route.platform === "apple" || route.platform === "soundcloud") {
      throw new Error("Tautan audio/katalog bukan sumber preview video.");
    }
    var endpoints = getCobaltEndpoints();
    var index = Number(serverIndex);
    if (!Number.isInteger(index) || index < 0 || index >= endpoints.length) {
      throw new Error("Server Cobalt preview tidak valid.");
    }
    var base = endpoints[index];
    var parentSignal = options.signal || null;
    var timeout = timeoutController(parentSignal, 65000);
    try {
      var rootResponse = await fetch(base + "/", {
        method: "GET", mode: "cors", credentials: "omit", cache: "no-store",
        headers: { "Accept": "application/json" }, signal: timeout.signal
      });
      if (!rootResponse.ok) throw new Error("Tidak merespons pemeriksaan layanan (HTTP " + rootResponse.status + ").");
      var rootData;
      try { rootData = await rootResponse.json(); }
      catch (e) { throw new Error("Respons identitas server bukan JSON."); }
      var services = rootData && rootData.cobalt && rootData.cobalt.services;
      if (Array.isArray(services) && !services.some(function (service) {
        return String(service).toLowerCase() === cobaltServiceName(route.platform);
      })) throw new Error("Tidak mencantumkan dukungan " + route.platform + ".");
      if (!rootData || (!rootData.cobalt && !Array.isArray(services))) {
        throw new Error("Endpoint tersebut bukan layanan Cobalt yang dikenali.");
      }

      var response = await fetch(base + "/", {
        method: "POST", mode: "cors", credentials: "omit", cache: "no-store",
        headers: { "Accept": "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          url: route.url,
          videoQuality: "720",
          downloadMode: "auto",
          filenameStyle: "pretty",
          alwaysProxy: options.alwaysProxy === true
        }),
        signal: timeout.signal
      });
      var payload;
      try { payload = await response.json(); }
      catch (e) { throw new Error("Respons preview bukan JSON (HTTP " + response.status + ")."); }
      if (!response.ok || payload.status === "error") {
        var rawErr = payload && payload.error && (payload.error.context && payload.error.context.message || payload.error.message || payload.error.code || (typeof payload.error === "string" ? payload.error : ""));
        throw new Error(humanizeError(rawErr, "Gagal memuat preview (HTTP " + response.status + ")."));
      }
      var picker = Array.isArray(payload.picker) ? payload.picker : [];
      if (["tunnel", "redirect", "picker"].indexOf(payload.status) < 0) {
        throw new Error("Status hasil bukan preview video yang dapat diputar (" + String(payload.status || "kosong") + ").");
      }
      var videoItem = picker.find(function (item) { return /video/i.test(String(item && item.type || "")) && item.url; });
      var direct = ["tunnel", "redirect"].indexOf(payload.status) >= 0 && payload.url ? payload.url : "";
      var rawPreview = videoItem && videoItem.url || direct;
      var previewUrl = safePreviewMediaUrl(rawPreview, base);
      if (!previewUrl) throw new Error("Tidak mengembalikan URL preview video HTTPS yang valid.");
      return { url: previewUrl, base: base, serverIndex: index, status: payload.status || "unknown" };
    } catch (error) {
      if (parentSignal && parentSignal.aborted) throw error;
      var pMsg = humanizeError(error, "Preview Cobalt gagal.");
      if (/^Cobalt\s+\d+\s*:/i.test(pMsg)) throw new Error(pMsg);
      throw new Error("Cobalt " + (index + 1) + ": " + pMsg);
    } finally { timeout.done(); }
  }

  async function cobaltDownload(raw, serverIndex, options) {
    options = options || {};
    var route = normaliseUrl(raw);
    if (route.platform === "web") throw new Error("Cobalt tidak mendukung halaman web umum.");
    if (MUSIC_ONLY[route.platform]) throw new Error("Tautan musik bukan video yang dapat diekstrak di sini.");
    var endpoints = getCobaltEndpoints();
    var index = Number(serverIndex);
    if (!Number.isInteger(index) || index < 0 || index >= endpoints.length) throw new Error("Server Cobalt tidak valid.");
    var base = endpoints[index];
    var requestedMode = options.mode === "video" ? "video" : "audio";
    var downloadMode = requestedMode === "video" ? "auto" : "audio";
    var quality = String(options.quality || "max");
    if (["max", "4320", "2160", "1440", "1080", "720", "480", "360", "240", "144"].indexOf(quality) < 0) quality = "max";
    var format = options.audioFormat || "best";
    if (["best", "mp3", "ogg", "wav", "opus"].indexOf(format) < 0) format = "best";
    var timeout = timeoutController(options.signal || null, options.timeoutMs || 180000);
    try {
      var rootResponse = await fetch(base + "/", {
        method: "GET", mode: "cors", credentials: "omit", cache: "no-store",
        headers: { "Accept": "application/json" }, signal: timeout.signal
      });
      if (!rootResponse.ok) throw new Error("Pemeriksaan layanan gagal (HTTP " + rootResponse.status + ").");
      var rootData;
      try { rootData = await rootResponse.json(); } catch (e) { throw new Error("Identitas server bukan JSON."); }
      var services = rootData && rootData.cobalt && rootData.cobalt.services;
      if (Array.isArray(services) && !services.some(function (service) { return String(service).toLowerCase() === cobaltServiceName(route.platform); })) {
        throw new Error("Server tidak mencantumkan dukungan " + route.platform + ".");
      }
      if (!rootData || (!rootData.cobalt && !Array.isArray(services))) throw new Error("Endpoint bukan layanan Cobalt yang dikenali.");
      var body = {
        url: route.url,
        downloadMode: downloadMode,
        filenameStyle: "pretty",
        alwaysProxy: true,
        disableMetadata: false
      };
      if (requestedMode === "audio") {
        body.audioFormat = format;
        body.audioBitrate = String(options.audioBitrate || "128");
      } else {
        body.videoQuality = quality;
        if (route.platform === "youtube") {
          body.youtubeVideoCodec = "h264";
          body.youtubeVideoContainer = "mp4";
        }
      }
      var response = await fetch(base + "/", {
        method: "POST", mode: "cors", credentials: "omit", cache: "no-store",
        headers: { "Accept": "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: timeout.signal
      });
      var payload;
      try { payload = await response.json(); } catch (e) { throw new Error("Respons unduhan bukan JSON (HTTP " + response.status + ")."); }
      if (!response.ok || payload.status === "error") {
        var errorText = payload && payload.error && (payload.error.context && payload.error.context.message || payload.error.message || payload.error.code || (typeof payload.error === "string" ? payload.error : ""));
        throw new Error(humanizeError(errorText, "Gagal mengambil media (HTTP " + response.status + ")."));
      }
      var mediaUrl = "", filename = String(payload.filename || "");
      if ((payload.status === "tunnel" || payload.status === "redirect") && payload.url) mediaUrl = payload.url;
      if (!mediaUrl && payload.status === "picker" && Array.isArray(payload.picker)) {
        var chosen = payload.picker.find(function (item) {
          return item && item.url && (requestedMode !== "audio" ? /video/i.test(String(item.type || "video")) : /audio/i.test(String(item.type || "")));
        }) || payload.picker.find(function (item) { return item && item.url; });
        if (chosen) { mediaUrl = chosen.url; filename = chosen.filename || filename; }
      }
      mediaUrl = safePreviewMediaUrl(mediaUrl, base);
      if (!mediaUrl) throw new Error("Server tidak mengembalikan URL media " + (requestedMode === "audio" ? "audio" : "video") + " yang valid.");
      return { url: mediaUrl, base: base, serverIndex: index, mode: requestedMode, downloadMode: downloadMode, filename: filename, platform: route.platform, quality: quality, payload: payload };
    } catch (error) {
      if (options.signal && options.signal.aborted) throw error;
      var dMsg = humanizeError(error, "Unduhan Cobalt gagal.");
      if (/^Cobalt\s+\d+\s*:/i.test(dMsg)) throw new Error(dMsg);
      throw new Error("Cobalt " + (index + 1) + ": " + dMsg);
    } finally { timeout.done(); }
  }

  async function fetchCobaltMedia(task, options) {
    options = options || {};
    if (!task || !task.url || !task.mode) throw new Error("Tugas media Cobalt tidak lengkap.");
    var safe = safePreviewMediaUrl(task.url, task.base || "https://cobalt.invalid");
    if (!safe) throw new Error("URL media Cobalt tidak aman.");
    var mode = (options.mode === "video" || task.mode === "video" || task.mode === "auto") ? "video" : "audio";
    var maxBytes = options.maxBytes > 0 ? options.maxBytes : (mode === "video" ? 180 : 250) * 1024 * 1024;
    var timeout = timeoutController(options.signal || null, options.timeoutMs || 20 * 60 * 1000);
    try {
      var response = await fetch(safe, {
        method: "GET", mode: "cors", credentials: "omit", cache: "no-store", redirect: "follow",
        headers: { "Accept": mode === "video" ? "video/mp4,video/*,application/octet-stream" : "audio/*,application/octet-stream" },
        signal: timeout.signal
      });
      if (!response.ok) throw new Error("Pengambilan media Cobalt gagal (HTTP " + response.status + ").");
      var type = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (/json|html|xml|^text\//i.test(type)) throw new Error("Server mengembalikan " + type + ", bukan media.");
      var total = Number(response.headers.get("content-length") || 0);
      if (total > maxBytes) throw new Error("Ukuran media melebihi batas aman " + Math.round(maxBytes / 1048576) + " MB.");
      var loaded = 0, chunks = [];
      if (response.body && typeof response.body.getReader === "function") {
        var reader = response.body.getReader();
        try {
          while (true) {
            var part = await reader.read();
            if (part.done) break;
            if (!part.value || !part.value.byteLength) continue;
            loaded += part.value.byteLength;
            if (loaded > maxBytes) { try { await reader.cancel(); } catch (e) {} throw new Error("Ukuran media melebihi batas aman " + Math.round(maxBytes / 1048576) + " MB."); }
            chunks.push(part.value);
            if (typeof options.onProgress === "function") options.onProgress({ loaded: loaded, total: total });
          }
        } finally { try { reader.releaseLock(); } catch (e) {} }
      } else {
        var fallback = await response.blob();
        loaded = fallback.size;
        if (loaded > maxBytes) throw new Error("Ukuran media melebihi batas aman " + Math.round(maxBytes / 1048576) + " MB.");
        chunks = [fallback];
      }
      if (!loaded || !chunks.length) throw new Error("File media Cobalt kosong.");
      var blob = new Blob(chunks, { type: type || (mode === "video" ? "video/mp4" : "audio/mpeg") });
      chunks.length = 0;
      if (mode === "audio" && blob.type.indexOf("audio/") !== 0 && blob.type !== "application/octet-stream") throw new Error("Cobalt tidak mengembalikan audio yang dapat dibaca (" + blob.type + ").");
      if (mode === "video" && blob.type.indexOf("video/") !== 0 && blob.type !== "application/octet-stream") throw new Error("Cobalt tidak mengembalikan video yang valid (" + blob.type + ").");
      var advertisedName = String(task.filename || "");
      var advertisedExt = (advertisedName.match(/\.([a-z0-9]{2,5})$/i) || [])[1];
      var validAudioExt = ["mp3", "m4a", "aac", "wav", "ogg", "opus", "webm", "flac"];
      var extension = mode === "video" ? (blob.type.indexOf("webm") >= 0 || /\.webm$/i.test(advertisedName) ? "webm" : "mp4") :
        (blob.type.indexOf("wav") >= 0 ? "wav" : blob.type.indexOf("ogg") >= 0 ? "ogg" : blob.type.indexOf("opus") >= 0 ? "opus" : blob.type.indexOf("aac") >= 0 ? "aac" : blob.type.indexOf("mp4") >= 0 ? "m4a" : blob.type.indexOf("mpeg") >= 0 ? "mp3" : (validAudioExt.indexOf(String(advertisedExt || "").toLowerCase()) >= 0 ? String(advertisedExt).toLowerCase() : "mp3"));
      var filename = advertisedName || (mode === "video" ? "video" : "audio");
      filename = filename.replace(/[\\/:*?"<>|\r\n]+/g, "_").replace(/\.[^.]+$/, "").trim() || (mode === "video" ? "video" : "audio");
      filename += "." + extension;
      var file = typeof File === "function" ? new File([blob], filename, { type: blob.type, lastModified: Date.now() }) : blob;
      if (typeof File !== "function") { try { Object.defineProperty(file, "name", { value: filename }); } catch (e) {} }
      return { file: file, blob: blob, filename: filename, bytes: loaded, type: blob.type, mode: mode };
    } finally { timeout.done(); }
  }

  async function fetchPreviewMedia(url, options) {
    options = options || {};
    var safe = safePreviewMediaUrl(url, "https://petik.local");
    if (!safe) throw new Error("URL preview tidak aman.");
    var maxBytes = options.maxBytes > 0 ? options.maxBytes : 250 * 1024 * 1024;
    var parent = options.signal || null;
    var timeout = timeoutController(parent, options.timeoutMs || 120000);
    try {
      var response = await fetch(safe, {
        method: "GET", mode: "cors", credentials: "omit", cache: "no-store", redirect: "follow",
        signal: timeout.signal,
        headers: { "Accept": "video/mp4,video/webm,video/*,application/octet-stream" }
      });
      if (parent && parent.aborted) throw new DOMException("Preview dibatalkan.", "AbortError");
      if (!response.ok) {
        var failed = new Error("Preview HTTP " + response.status);
        failed.status = response.status;
        throw failed;
      }
      var type = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      var total = Number(response.headers.get("content-length") || 0);
      if (total > maxBytes) {
        var oversized = new Error("Preview lebih besar dari batas pemutaran di browser.");
        oversized.tooLarge = true;
        oversized.total = total;
        throw oversized;
      }
      var loaded = 0, chunks = [];
      if (response.body && typeof response.body.getReader === "function") {
        var reader = response.body.getReader();
        try {
          while (true) {
            var part = await reader.read();
            if (part.done) break;
            if (!part.value || !part.value.byteLength) continue;
            loaded += part.value.byteLength;
            if (loaded > maxBytes) {
              try { await reader.cancel(); } catch (e) {}
              var over = new Error("Preview lebih besar dari batas pemutaran di browser.");
              over.tooLarge = true;
              throw over;
            }
            chunks.push(part.value);
            if (typeof options.onProgress === "function") options.onProgress({ loaded: loaded, total: total });
          }
        } finally { try { reader.releaseLock(); } catch (e) {} }
      } else {
        var fallback = await response.blob();
        loaded = fallback.size;
        if (loaded > maxBytes) {
          var overBlob = new Error("Preview lebih besar dari batas pemutaran di browser.");
          overBlob.tooLarge = true;
          throw overBlob;
        }
        chunks = [new Uint8Array(await fallback.arrayBuffer())];
      }
      if (!loaded) throw new Error("Preview kosong.");
      var untyped = new Blob(chunks);
      chunks = [];
      var head = new Uint8Array(await untyped.slice(0, 12).arrayBuffer());
      var brand = head.length >= 8 ? String.fromCharCode(head[4], head[5], head[6], head[7]) : "";
      var webm = head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
      if (brand !== "ftyp" && !webm) {
        throw new Error(/json|html|xml|^text\//.test(type) ? "Server mengembalikan " + (type || "bukan video") + ", bukan berkas video." : "Isi preview bukan MP4 atau WebM.");
      }
      var mime = webm ? "video/webm" : (type.indexOf("video/") === 0 ? type : "video/mp4");
      return new Blob([untyped], { type: mime });
    } finally { timeout.done(); }
  }

  var api = {
    normaliseUrl: normaliseUrl,
    inspect: inspect,
    downloadVideo: downloadVideo,
    downloadAudio: downloadAudio,
    removeTemporaryFile: removeTemporaryFile,
    cleanupOrphanTempFiles: cleanupOrphanTempFiles,
    cobaltPreview: cobaltPreview,
    cobaltDownload: cobaltDownload,
    fetchCobaltMedia: fetchCobaltMedia,
    fetchPreviewMedia: fetchPreviewMedia,
    safePreviewMediaUrl: safePreviewMediaUrl,
    clearHealthCache: clearHealthCache,
    endpoints: API,
    cobaltPreviewEndpoints: COBALT_PREVIEW_APIS.slice(),
    getCobaltEndpoints: getCobaltEndpoints,
    getCustomEndpoints: getCustomEndpoints,
    setCustomEndpoints: setCustomEndpoints,
    truncateText: truncateText,
    humanizeError: humanizeError
  };
  root.PetikBridge = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

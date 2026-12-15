/*
 * COOP/COEP + cache offline service worker for VideoPlayer's Vocal Remover page.
 * GitHub Pages cannot configure these response headers directly.
 *
 * IMPORTANT: /petik/ is an independent top-level page. Its HTML and all
 * subresources must pass through unchanged, without COEP/COOP/CORP headers.
 * This keeps third-party fonts, embeds, and downloader resources independent
 * while preserving cross-origin isolation on the Vocal Remover page.
 *
 * Cross-origin requests, media, and Range responses are left untouched.
 * Offline: same-origin responses use the app cache.
 */
var CACHE_PREFIX = "vp-app-";
var CACHE_VERSION = "0";
try { CACHE_VERSION = new URL(self.location.href).searchParams.get("v") || "0"; } catch (error) {}
var CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

/* Berkas kecil yang disimpan saat install. Yang gagal diambil dilewati (tidak membatalkan install).
   ort/*.wasm sengaja tidak di sini: disimpan otomatis saat pertama dipakai (11 MB dan 22 MB). */
var PRECACHE_STATIC = [
  "./", "index.html", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png",
  "styles/fonts.css",
  "fonts/outfit-latin-wght-normal.woff2", "fonts/fraunces-latin-wght-normal.woff2",
  "fonts/fraunces-latin-wght-italic.woff2", "fonts/jetbrains-mono-latin-wght-normal.woff2",
  "lib/lame.min.js",
  "ort/ort.wasm.min.js", "ort/ort.webgpu.min.js", "ort/ort-wasm-simd-threaded.mjs", "ort/ort-wasm-simd-threaded.jsep.mjs"
];
var PRECACHE_SCRIPTS = [
  "theme.js", "vp-diag.js", "media-coordinator.js", "petik-opfs.js", "studio-ui.js", "styles/studio.css", "styles/liquid-glass.css",
  "exporter.js", "mp4mux.js", "zip.js", "vp9webm.js", "petik.js", "mobile.js", "convenience.js",
  "worker.js", "dsp.js", "dsp-worker.js", "spleeter-stages.js", "pipeline.js", "dsp-pool.js", "firstproc.js", "encoder.js",
];

function wrap(response) {
  if (response.status === 0 || response.type === "opaque" || response.type === "opaqueredirect" || response.status === 206) {
    return response;
  }
  var headers = new Headers(response.headers);
  headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: headers
  });
}

async function precache() {
  var cache = await caches.open(CACHE_NAME);
  var q = CACHE_VERSION && CACHE_VERSION !== "0" ? "?v=" + encodeURIComponent(CACHE_VERSION) : "";
  var list = PRECACHE_STATIC.concat(PRECACHE_SCRIPTS.map(function (p) { return p + q; }));
  await Promise.all(list.map(async function (path) {
    try {
      var request = new Request(new URL(path, self.registration.scope).href, { cache: "reload" });
      var response = await fetch(request);
      if (response.ok && response.status === 200) await cache.put(request, wrap(response));
    } catch (error) {}
  }));
}

async function dropOldCaches() {
  var keys = await caches.keys();
  var legacyTranslatorCaches = ["vp-video-translator-models-v1", "vp-video-translator-remote-v1"];
  await Promise.all(keys.filter(function (key) {
    return (key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME)
      || legacyTranslatorCaches.indexOf(key) !== -1;
  }).map(function (key) { return caches.delete(key); }));
}

self.addEventListener("install", function (event) {
  self.skipWaiting();
  event.waitUntil(precache());
});

self.addEventListener("activate", function (event) {
  event.waitUntil(Promise.all([self.clients.claim(), dropOldCaches()]));
});

function isPetikPath(pathname) {
  var petikRoot;
  try {
    petikRoot = new URL("petik/", self.registration.scope).pathname;
  } catch (error) {
    return false;
  }
  var petikWithoutSlash = petikRoot.replace(/\/$/, "");
  return pathname === petikWithoutSlash || pathname.indexOf(petikRoot) === 0;
}

function isOrtPath(pathname) {
  try {
    return pathname.indexOf(new URL("ort/", self.registration.scope).pathname) === 0;
  } catch (error) {
    return false;
  }
}

function isModelPath(pathname) {
  try {
    return pathname.indexOf(new URL("models/", self.registration.scope).pathname) === 0;
  } catch (error) {
    return false;
  }
}

function isIconPath(pathname) {
  try {
    return pathname.indexOf(new URL("icons/", self.registration.scope).pathname) === 0;
  } catch (error) {
    return false;
  }
}

function isVersionedAsset(url, request) {
  if (request.mode === "navigate") return false;
  if (!CACHE_VERSION || CACHE_VERSION === "0") return false;
  return url.searchParams.get("v") === CACHE_VERSION;
}

async function handle(request, cacheFirst, skipSwCache) {
  var cache = skipSwCache ? null : await caches.open(CACHE_NAME);
  if (cacheFirst && cache) {
    var hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
  }
  try {
    var response = await fetch(request);
    var shouldCache = !skipSwCache && cache && request.method === "GET" && response.status === 200 && response.type !== "opaque" && response.type !== "opaqueredirect";
    var cacheCopy = shouldCache ? response.clone() : null;
    var out = wrap(response);
    if (cacheCopy && out !== response) {
      cache.put(request, wrap(cacheCopy)).catch(function () {});
    }
    return out;
  } catch (error) {
    var cached = cache ? await cache.match(request, { ignoreSearch: true }) : null;
    if (!cached && cache && request.mode === "navigate") {
      cached = await cache.match(new URL("index.html", self.registration.scope).href, { ignoreSearch: true })
        || await cache.match(self.registration.scope, { ignoreSearch: true });
    }
    if (cached) return cached;
    console.error(error);
    return Response.error();
  }
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") return;

  var url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Do not wrap Petik navigation, HTML, CSS, scripts, icons, manifest, or media.
  if (isPetikPath(url.pathname)) return;

  var iconFile = isIconPath(url.pathname);
  if (!iconFile && (request.destination === "video" || request.destination === "audio" || request.destination === "image")) return;
  if (request.headers && request.headers.has("range")) return;

  var cacheFirst = isOrtPath(url.pathname) || iconFile || isVersionedAsset(url, request);
  event.respondWith(handle(request, cacheFirst, isModelPath(url.pathname)));
});

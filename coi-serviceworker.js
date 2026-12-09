/*
 * COOP/COEP + cache offline service worker for VideoPlayer's Vocal Remover page.
 * GitHub Pages cannot configure these response headers directly.
 *
 * IMPORTANT: /petik/ is an independent top-level page. Its HTML and all
 * subresources must pass through unchanged, without COEP/COOP/CORP headers.
 * This keeps third-party fonts, embeds, and downloader resources independent
 * while preserving cross-origin isolation on the Vocal Remover page.
 *
 * Cross-origin requests, media, and Range responses are also left untouched,
 * except for the explicitly allowlisted Video Translator runtime host (jsDelivr).
 *
 * Offline: same-origin responses use the app cache. The optional remote cache
 * stores only CORS runtime responses from jsDelivr. Model weights/tokenizers
 * use Transformers.js' dedicated Cache API customCache.
 */
var CACHE_PREFIX = "vp-app-";
var CACHE_VERSION = "0";
var VIDEO_TRANSLATOR_CACHE = "vp-video-translator-remote-v1";
try { CACHE_VERSION = new URL(self.location.href).searchParams.get("v") || "0"; } catch (error) {}
var CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

/* Berkas kecil yang disimpan saat install. Yang gagal diambil dilewati (tidak membatalkan install).
   ort/*.wasm sengaja tidak di sini: disimpan otomatis saat pertama dipakai (11 MB dan 22 MB). */
var PRECACHE_STATIC = [
  "./", "index.html", "manifest.webmanifest",
  "lib/lame.min.js",
  "ort/ort.wasm.min.js", "ort/ort.webgpu.min.js", "ort/ort-wasm-simd-threaded.mjs", "ort/ort-wasm-simd-threaded.jsep.mjs"
];
var PRECACHE_SCRIPTS = [
  "theme.js", "media-coordinator.js", "studio-ui.js", "styles/studio.css",
  "exporter.js", "mp4mux.js", "zip.js", "vp9webm.js", "petik.js", "mobile.js", "convenience.js",
  "worker.js", "dsp.js", "dsp-worker.js", "spleeter-stages.js", "pipeline.js", "dsp-pool.js", "firstproc.js", "encoder.js",
  "video-translator/styles.css", "video-translator/app.js"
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
  await Promise.all(keys.filter(function (key) {
    return key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME;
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

function isVideoTranslatorRemoteHost(hostname) {
  /* The models use Transformers.js' dedicated Cache API customCache.
     This service-worker cache is reserved for the runtime modules from jsDelivr. */
  return hostname === "cdn.jsdelivr.net";
}

async function handleVideoTranslatorRemote(event) {
  var request = event.request;
  var cache = await caches.open(VIDEO_TRANSLATOR_CACHE);
  try {
    var response = await fetch(request);
    /* Cache only complete, readable CORS responses. Never cache opaque or partial Range data. */
    if (request.method === "GET" && !request.headers.has("range") && response.status === 200
      && response.type !== "opaque" && response.type !== "opaqueredirect") {
      try {
        /* Save alongside the caller's download rather than blocking delivery on
           a second full read of a large model response. */
        event.waitUntil(cache.put(request, response.clone()).catch(function () {}));
      } catch (cacheError) {}
    }
    return response;
  } catch (error) {
    var cached = await cache.match(request);
    if (cached) return cached;
    console.error("Video Translator remote cache miss", error);
    return Response.error();
  }
}

async function handle(request, ortFile, skipSwCache) {
  var cache = skipSwCache ? null : await caches.open(CACHE_NAME);
  if (ortFile && cache) {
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

  if (url.origin !== self.location.origin) {
    if (isVideoTranslatorRemoteHost(url.hostname) && !request.headers.has("range")) {
      event.respondWith((async function () {
        /* Petik remains isolated and does not use the Video Translator remote cache. */
        try {
          var client = event.clientId ? await self.clients.get(event.clientId) : null;
          if (client && isPetikPath(new URL(client.url).pathname)) return fetch(request);
        } catch (error) {}
        return handleVideoTranslatorRemote(event);
      })());
    }
    return;
  }

  // Do not wrap Petik navigation, HTML, CSS, scripts, icons, manifest, or media.
  if (isPetikPath(url.pathname)) return;

  if (request.destination === "video" || request.destination === "audio" || request.destination === "image") return;
  if (request.headers && request.headers.has("range")) return;

  event.respondWith(handle(request, isOrtPath(url.pathname), isModelPath(url.pathname)));
});

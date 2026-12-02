/*
 * COOP/COEP service worker for VideoPlayer's Vocal Remover page.
 * GitHub Pages cannot configure these response headers directly.
 *
 * IMPORTANT: /petik/ is an independent top-level page. Its HTML and all
 * subresources must pass through unchanged, without COEP/COOP/CORP headers.
 * This keeps third-party fonts, embeds, and downloader resources independent
 * while preserving cross-origin isolation on the Vocal Remover page.
 *
 * Cross-origin requests, media, and Range responses are also left untouched.
 */
self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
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

self.addEventListener("fetch", function (event) {
  var request = event.request;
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

  if (request.destination === "video" || request.destination === "audio" || request.destination === "image") return;
  if (request.headers && request.headers.has("range")) return;

  event.respondWith(fetch(request).then(function (response) {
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
  }).catch(function (error) {
    console.error(error);
    return Response.error();
  }));
});

/* Service worker COOP/COEP.
   GitHub Pages tidak bisa mengatur header sendiri. Header ini membuat
   halaman cross-origin isolated supaya WASM bisa memakai lebih dari
   satu thread (SharedArrayBuffer). Tidak mengubah isi berkas.

   Permintaan lintas-origin, media, dan Range tidak dibungkus. Safari
   membatalkan pemutaran video bila service worker menulis ulang respons
   206, dan COEP tetap mengizinkan media CORS yang diambil browser sendiri. */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function (e) {
  var r = e.request;
  if (r.cache === "only-if-cached" && r.mode !== "same-origin") return;
  var url;
  try { url = new URL(r.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (r.destination === "video" || r.destination === "audio" || r.destination === "image") return;
  if (r.headers && r.headers.has("range")) return;
  e.respondWith(fetch(r).then(function (res) {
    if (res.status === 0 || res.type === "opaque" || res.type === "opaqueredirect" || res.status === 206) return res;
    var h = new Headers(res.headers);
    h.set("Cross-Origin-Embedder-Policy", "require-corp");
    h.set("Cross-Origin-Opener-Policy", "same-origin");
    h.set("Cross-Origin-Resource-Policy", "same-origin");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  }).catch(function (err) {
    console.error(err);
    return Response.error();
  }));
});

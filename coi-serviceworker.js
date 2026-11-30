/* Service worker COOP/COEP.
   GitHub Pages tidak bisa mengatur header sendiri. Header ini membuat
   halaman cross-origin isolated supaya WASM bisa memakai lebih dari
   satu thread (SharedArrayBuffer). Tidak mengubah isi berkas. */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function (e) {
  var r = e.request;
  if (r.cache === "only-if-cached" && r.mode !== "same-origin") return;
  e.respondWith(fetch(r).then(function (res) {
    if (res.status === 0 || res.type === "opaque" || res.type === "opaqueredirect") return res;
    var h = new Headers(res.headers);
    h.set("Cross-Origin-Embedder-Policy", "require-corp");
    h.set("Cross-Origin-Opener-Policy", "same-origin");
    h.set("Cross-Origin-Resource-Policy", "cross-origin");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  }).catch(function (err) {
    console.error(err);
    return Response.error();
  }));
});

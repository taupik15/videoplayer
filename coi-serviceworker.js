// Menambah header COOP/COEP supaya halaman "cross-origin isolated" (butuh untuk multi-thread WASM).
// GitHub Pages tidak bisa mengatur header sendiri, jadi dilakukan lewat service worker.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 const r=e.request;
 if(r.cache==='only-if-cached'&&r.mode!=='same-origin')return;
 e.respondWith(fetch(r).then(res=>{
  if(res.status===0||res.type==='opaque'||res.type==='opaqueredirect')return res;
  const h=new Headers(res.headers);
  h.set('Cross-Origin-Embedder-Policy','require-corp');
  h.set('Cross-Origin-Opener-Policy','same-origin');
  h.set('Cross-Origin-Resource-Policy','cross-origin');
  return new Response(res.body,{status:res.status,statusText:res.statusText,headers:h});
 }).catch(err=>{console.error(err);return Response.error()}));
});

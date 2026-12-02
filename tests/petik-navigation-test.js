"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const worker = fs.readFileSync(path.join(root, "coi-serviceworker.js"), "utf8");
const petikRoot = path.join(root, "petik");
const petikHtml = fs.readFileSync(path.join(petikRoot, "index.html"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(petikRoot, "manifest.webmanifest"), "utf8"));

assert.match(html, /<title>VideoPlayer v10\.10\.0/);
assert.match(html, /coi-serviceworker\.js\?v=111/);
assert.match(html, /Always register\/check the worker, even when this document is already/);
assert.match(html, /<nav[^>]*aria-label="Menu utama VideoPlayer"/);
assert.match(html, /href="\.\/"[^>]*aria-current="page"/);
assert.match(html, /href="\.\/petik\/"[^>]*target="_blank"[^>]*rel="noopener"/);
assert.doesNotMatch(html, /id="petikFrame"|<iframe[^>]*Petik Downloader/i, "outer Petik iframe must be removed");
assert.doesNotMatch(html, /id="petikView"|viewSwitcher|tabPetik|petikFrame\.src/);
assert.match(html, /id="petikCard"[\s\S]*id="petikUrl"[\s\S]*id="petikImport"/, "Vocal Remover link-import workflow must remain present");
assert.match(html, /id="threads"/);
assert.match(html, /id="model"/);
assert.match(html, /id="pcsel"/);

assert.match(worker, /function isPetikPath\(pathname\)/);
assert.match(worker, /new URL\("petik\/", self\.registration\.scope\)/);
assert.match(worker, /if \(isPetikPath\(url\.pathname\)\) return;/);
assert.match(worker, /Cross-Origin-Embedder-Policy/, "COEP injection must remain for the Vocal Remover page");
assert.match(worker, /Cross-Origin-Opener-Policy/);
assert.match(worker, /Cross-Origin-Resource-Policy/);

assert.match(petikHtml, /<title>Petik — Downloader Media Publik<\/title>/);
assert.match(petikHtml, /class="vp-site-nav"/);
assert.match(petikHtml, /href="\.\.\/"[^>]*aria-label="Kembali ke Vocal Remover"/);
assert.match(petikHtml, /petik-app-v3_16\.js\?v=3\.17\.0/);
assert.match(petikHtml, /petik-youtube-v1_16_1\.js\?v=1\.21\.0/);
assert.doesNotMatch(petikHtml, /coi-serviceworker|Cross-Origin-Embedder-Policy/);
assert.equal(manifest.start_url, "./");
assert.equal(manifest.scope, "./");
for (const rel of ["assets/index-CmY0gYam.css", "assets/petik-gallery-v3_7.css", "assets/petik-v3_7.css", "assets/petik-app-v3_16.js", "assets/petik-youtube-v1_16_1.js", "assets/petik-recovery-v1_21.js", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png"]) {
  assert.ok(fs.existsSync(path.join(petikRoot, rel)), `Petik local asset missing: ${rel}`);
}

async function testServiceWorkerRouting() {
  const handlers = Object.create(null);
  let fetchCalls = 0;
  const self = {
    registration: { scope: "https://taupik15.github.io/videoplayer/" },
    location: { origin: "https://taupik15.github.io" },
    addEventListener(name, callback) { handlers[name] = callback; },
    skipWaiting() {},
    clients: { claim: async () => {} }
  };
  const context = {
    self, URL, Headers, Response,
    console,
    fetch: async () => { fetchCalls++; return new Response("ok", { status: 200 }); }
  };
  vm.runInNewContext(worker, context, { filename: "coi-serviceworker.js" });
  assert.equal(typeof handlers.fetch, "function", "service worker fetch handler must be installed");

  const petikEvent = {
    request: {
      url: "https://taupik15.github.io/videoplayer/petik/assets/petik-v3_7.css",
      cache: "default", mode: "no-cors", destination: "style", headers: new Headers()
    },
    didRespond: false,
    respondWith() { this.didRespond = true; }
  };
  handlers.fetch(petikEvent);
  assert.equal(petikEvent.didRespond, false, "Petik requests must pass through untouched");
  assert.equal(fetchCalls, 0, "Petik requests must not be wrapped by the COI worker");

  const oldSlashlessEvent = {
    request: {
      url: "https://taupik15.github.io/videoplayer/petik",
      cache: "default", mode: "navigate", destination: "document", headers: new Headers()
    },
    didRespond: false,
    respondWith() { this.didRespond = true; }
  };
  handlers.fetch(oldSlashlessEvent);
  assert.equal(oldSlashlessEvent.didRespond, false, "slashless Petik path must also bypass COI wrapping");

  const vocalEvent = {
    request: {
      url: "https://taupik15.github.io/videoplayer/index.html",
      cache: "default", mode: "navigate", destination: "document", headers: new Headers()
    },
    responsePromise: null,
    respondWith(promise) { this.responsePromise = promise; }
  };
  handlers.fetch(vocalEvent);
  assert.ok(vocalEvent.responsePromise, "VideoPlayer root requests must still be wrapped");
  const response = await vocalEvent.responsePromise;
  assert.equal(response.headers.get("Cross-Origin-Embedder-Policy"), "require-corp");
  assert.equal(response.headers.get("Cross-Origin-Opener-Policy"), "same-origin");
  assert.equal(response.headers.get("Cross-Origin-Resource-Policy"), "same-origin");
  assert.equal(fetchCalls, 1, "only the VideoPlayer request should pass through the wrapped fetch path");
}

testServiceWorkerRouting().then(() => {
  console.log("Petik navigation/COEP QA: separate top-level page, local v3.17.0 assets, back navigation, no outer iframe, Petik path pass-through, VideoPlayer COEP retained — passed");
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});

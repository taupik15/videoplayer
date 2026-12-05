/* Petik YouTube diagnostics UI patch v1.16.1.
 * Loaded before the main app. It only intercepts the app's own /api/inspect
 * response for an upstream YouTube 429 so the website does not continue
 * probing other extractors after the Petik API has already entered cooldown.
 */
(() => {
  'use strict';

  const nativeFetch = window.fetch.bind(window);
  let lastYoutubeIssue = null;
  let lastYoutubeIssueMessage = '';
  let lastYoutubeRetryAfter = null;

  function youtubeUrl(value) {
    try {
      const host = new URL(String(value || '')).hostname.toLowerCase().replace(/^www\./, '');
      return host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com');
    } catch (_) {
      return false;
    }
  }

  function requestInfo(input, init) {
    const url = input instanceof Request ? input.url : String(input || '');
    const method = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    let body = init?.body;
    if (typeof body !== 'string' && input instanceof Request) body = '';
    let payload = null;
    if (typeof body === 'string') {
      try { payload = JSON.parse(body); } catch (_) { payload = null; }
    }
    let pathname = '';
    try { pathname = new URL(url, window.location.href).pathname; } catch (_) { pathname = ''; }
    return { pathname, method, payload, isYoutube: youtubeUrl(payload?.url) };
  }

  function makeEmptyInspectResponse() {
    return new Response(JSON.stringify({
      success: true,
      status: 'ready',
      service: 'youtube',
      title: 'Video YouTube',
      author: null,
      duration: null,
      thumbnail: null,
      previewUrl: null,
      directUrls: { video: null, audio: null },
      videoOptions: [],
      audioOptions: [],
      mediaItems: [],
      photoItems: [],
      mediaCounts: { total: 0, photos: 0, videos: 0 },
      galleryAvailable: false,
      galleryLimit: 0,
      mediaLimit: 0,
      defaultVideoQuality: 'max',
      defaultAudioQuality: 'best'
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }

  window.fetch = async function petikYoutubeFetch(input, init) {
    const info = requestInfo(input, init);
    const isInspect = info.method === 'POST' && /\/api\/inspect\/?$/.test(info.pathname);
    const isDownload = info.method === 'POST' && /\/api\/download\/?$/.test(info.pathname);
    const trackedYoutubeRequest = info.isYoutube && (isInspect || isDownload);

    if (isInspect) clearEmbed();
    if (trackedYoutubeRequest && isInspect) {
      lastYoutubeIssue = null;
      lastYoutubeIssueMessage = '';
      lastYoutubeRetryAfter = null;
    }

    const response = await nativeFetch(input, init);
    if (!trackedYoutubeRequest) return response;

    let payload = null;
    try { payload = await response.clone().json(); } catch (_) { payload = null; }
    const error = payload?.error || {};
    const context = error.context || {};
    const code = String(error.code || '');
    const message = String(context.message || payload?.detail || '');
    const service = String(context.service || payload?.service || '').toLowerCase();
    const isYoutubeRateLimit = service === 'youtube'
      && (code === 'error.api.rate.limit' || response.status === 429)
      && /youtube|429|rate limit|membatasi/i.test(message);
    const isBotCheck = service === 'youtube'
      && code === 'error.api.youtube.restricted'
      && /anti.?bot|pemeriksaan anti-bot|sign in to confirm|not a bot/i.test(message);

    if (isInspect && (isYoutubeRateLimit || isBotCheck)) {
      // v1.21: beri tahu modul pemulihan (restart server YouTube) tanpa mengubah alur lama.
      let origin = '';
      try { origin = new URL(info.pathname ? (input instanceof Request ? input.url : String(input)) : '', window.location.href).origin; } catch (_) { origin = ''; }
      try { window.dispatchEvent(new CustomEvent('petik:youtube-issue', { detail: { issue: isYoutubeRateLimit ? 'rate_limit' : 'bot_check', base: origin, url: String(info.payload?.url || '') } })); } catch (_) { /* no-op */ }
    }

    if (isYoutubeRateLimit) {
      lastYoutubeIssue = 'rate_limit';
      lastYoutubeIssueMessage = message;
      const retryAfterHeader = Number(response.headers.get('Retry-After'));
      lastYoutubeRetryAfter = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0 ? Math.ceil(retryAfterHeader) : null;
      // Return a valid zero-format inspection result to stop app-level API/Piped
      // retries. The normal UI still keeps save disabled and may show noembed preview.
      if (isInspect) return makeEmptyInspectResponse();
      return response;
    }

    if (isBotCheck) {
      lastYoutubeIssue = 'bot_check';
      lastYoutubeIssueMessage = message;
    }
    return response;
  };

  function improvedMessage(text) {
    if (lastYoutubeIssue === 'rate_limit') {
      const waitText = lastYoutubeRetryAfter ? ` Tunggu sekitar ${lastYoutubeRetryAfter} detik sebelum mencoba lagi.` : ' Tunggu cooldown yang ditentukan server sebelum mencoba lagi.';
      return 'YouTube mengembalikan HTTP 429 ke server Petik. Petik menghentikan retry dan percobaan client cadangan.' + waitText + ' Jangan kirim ulang tautan berkali-kali selama cooldown. Preview tetap bisa diputar lewat tombol ▶.';
    }
    if (lastYoutubeIssue === 'bot_check') {
      return 'YouTube menolak sesi anonim server Petik melalui pemeriksaan anti-bot. Preview mungkin tetap tersedia, tetapi format unduhan belum diberikan. Ini bukan masalah kata sandi akunmu.';
    }
    return text;
  }

  function updateStatusText() {
    const genericMessages = [
      'YouTube belum didukung oleh server unduhan yang tersedia.',
      'YouTube belum didukung oleh server unduhan yang tersedia. Preview tetap ditampilkan, tetapi tombol Simpan tidak tersedia.',
      'Tautan dikenali, tetapi API tidak menemukan format video maupun audio yang bisa disimpan.',
      'YouTube belum didukung oleh server unduhan yang tersedia. Preview tetap ditampilkan, tetapi media ini tidak dapat disimpan melalui API saat ini.'
    ];
    const statusIds = ['status-area', 'availability-note', 'manager-status'];
    for (const id of statusIds) {
      const element = document.getElementById(id);
      if (!element) continue;
      const current = String(element.textContent || '').trim();
      if (genericMessages.some((text) => current.includes(text))) {
        const next = improvedMessage(current);
        if (next !== current) element.textContent = next;
      }
    }
  }

  const observer = new MutationObserver(updateStatusText);
  const startObserver = () => {
    const ids = ['status-area', 'availability-note', 'manager-status'];
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) observer.observe(el, { childList: true, characterData: true, subtree: true });
    }
    updateStatusText();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  else startObserver();

  // ---- v1.16: preview YouTube langsung di browser pengguna ----------------
  // Embed resmi YouTube berjalan dari IP perangkat pengguna, bukan IP Render,
  // jadi tetap bisa diputar walaupun server API sedang kena 429.
  function youtubeId(value) {
    try {
      const u = new URL(String(value || '').trim());
      const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
      let id = '';
      if (host === 'youtu.be') id = u.pathname.split('/')[1] || '';
      else if (host === 'youtube.com' || host === 'music.youtube.com') {
        if (u.pathname === '/watch') id = u.searchParams.get('v') || '';
        else {
          const m = u.pathname.match(/^\/(shorts|embed|live|v)\/([\w-]{11})/);
          if (m) id = m[2];
        }
      }
      return /^[\w-]{11}$/.test(id) ? id : '';
    } catch (_) { return ''; }
  }

  function clearEmbed() {
    const wrap = document.getElementById('thumbnail-wrap');
    if (!wrap) return;
    wrap.querySelectorAll('iframe.petik-yt-embed-frame, .petik-yt-embed-btn').forEach((node) => node.remove());
    delete wrap.dataset.ytId;
  }

  function ensureEmbedButton() {
    const card = document.getElementById('result-card');
    const wrap = document.getElementById('thumbnail-wrap');
    const input = document.getElementById('source-url');
    if (!card || !wrap || !input) return;
    const id = youtubeId(input.value);
    if (card.hidden || !id) { clearEmbed(); return; }
    // Tautan berganti: buang iframe/tombol milik video sebelumnya.
    if (wrap.dataset.ytId && wrap.dataset.ytId !== id) clearEmbed();
    if (wrap.querySelector('.petik-yt-embed-frame') || wrap.querySelector('.petik-yt-embed-btn')) return;
    wrap.dataset.ytId = id;
    wrap.style.position = wrap.style.position || 'relative';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'petik-yt-embed-btn';
    button.textContent = '▶ Putar preview';
    button.setAttribute('style', 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:5;padding:12px 20px;border:0;border-radius:999px;background:#b8683a;color:#fff;font:600 15px Outfit,system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.28)');
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const frame = document.createElement('iframe');
      frame.src = 'https://www.youtube-nocookie.com/embed/' + id + '?playsinline=1&autoplay=1&rel=0';
      frame.title = 'Preview YouTube';
      frame.className = 'petik-yt-embed-frame';
      frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      frame.allowFullscreen = true;
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;z-index:6');
      wrap.appendChild(frame);
      button.remove();
    });
    wrap.appendChild(button);
  }

  document.addEventListener('input', (event) => {
    if (event.target && event.target.id === 'source-url') clearEmbed();
  }, true);

  const embedObserver = new MutationObserver(() => { try { ensureEmbedButton(); } catch (_) {} });
  const startEmbedObserver = () => {
    const card = document.getElementById('result-card');
    if (card) embedObserver.observe(card, { attributes: true, childList: true, subtree: true });
    else if (document.body) embedObserver.observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startEmbedObserver, { once: true });
  else startEmbedObserver();

  window.PetikYouTubeDiagnostics = Object.freeze({
    version: '1.21.0',
    get lastIssue() { return lastYoutubeIssue; },
    get lastIssueMessage() { return lastYoutubeIssueMessage; },
    get retryAfterSeconds() { return lastYoutubeRetryAfter; }
  });
})();

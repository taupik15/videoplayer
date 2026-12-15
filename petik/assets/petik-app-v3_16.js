(() => {
  'use strict';

  // v3.17.11: 4 server Petik (2 YouTube + 2 Sosmed) dengan failover otomatis.
  const API_SOCIAL_LIST = [
    'https://petik-universal-api-masx.onrender.com',
    'https://petik-universal-api-0bsc.onrender.com'
  ];
  const API_YT_LIST = [
    'https://petik-universal-api-i3u5.onrender.com',
    'https://petik-universal-api-wnjn.onrender.com'
  ];
  const API_SOCIAL = API_SOCIAL_LIST[0];
  const API_YT = API_YT_LIST[0];
  const COBALT_APIS = ['https://rue-cobalt.xenon.zone', 'https://cobaltapi.cjs.nz'];
  const PIPED_APIS = ['https://api.piped.private.coffee'];
  const STORAGE = { api: 'petik.api', history: 'petik.history', prefs: 'petik.prefs', platformPrefs: 'petik.platformPrefs' };
  const LABELS = {
    youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok',
    twitter: 'X', reddit: 'Reddit', vimeo: 'Vimeo', pinterest: 'Pinterest',
    soundcloud: 'SoundCloud', spotify: 'Spotify', applemusic: 'Apple Music', telegram: 'Telegram', threads: 'Threads', snapchat: 'Snapchat', dailymotion: 'Dailymotion', linkedin: 'LinkedIn',
    twitch: 'Twitch', bluesky: 'Bluesky', bilibili: 'Bilibili', streamable: 'Streamable', web: 'Halaman Web', other: 'Tautan'
  };
  const SERVICE_MAP = {
    youtube: 'youtube', instagram: 'instagram', facebook: 'facebook', tiktok: 'tiktok',
    twitter: 'twitter', reddit: 'reddit', vimeo: 'vimeo', pinterest: 'pinterest',
    soundcloud: 'soundcloud', spotify: 'spotify', applemusic: 'applemusic', telegram: 'telegram', threads: 'threads', snapchat: 'snapchat', dailymotion: 'dailymotion', linkedin: 'linkedin',
    twitch: 'twitch', bluesky: 'bluesky', bilibili: 'bilibili', streamable: 'streamable', web: 'web'
  };
  const DEFAULT_QUALITY = [
    { id: 'max', label: 'Terbaik yang tersedia' }, { id: '1080', label: 'Maksimal 1080p' },
    { id: '720', label: 'Maksimal 720p' }, { id: '480', label: 'Maksimal 480p' },
    { id: '360', label: 'Maksimal 360p' }
  ];
  const $ = (id) => document.getElementById(id);
  const ui = {
    form: $('download-form'), url: $('source-url'), detected: $('detected-platform'), paste: $('paste-button'), clearUrl: $('clear-url-button'),
    videoTab: $('video-tab'), audioTab: $('audio-tab'), modeTabs: $('video-tab').parentElement, ambil: $('ambil-button'), status: $('status-area'),
    galleryPanel: $('gallery-panel'), galleryInfo: $('gallery-info'), galleryCount: $('gallery-count'), galleryGrid: $('gallery-grid'), galleryLinks: $('gallery-download-links'),
    galleryAll: $('gallery-select-all'), galleryNone: $('gallery-select-none'), galleryZip: $('gallery-zip'), galleryDownload: $('gallery-download'),
    galleryPreviewDialog: $('gallery-preview-dialog'), galleryPreviewTitle: $('gallery-preview-title'), galleryPreviewContent: $('gallery-preview-content'),
    imagePreview: $('media-image-preview'), audioPreview: $('media-audio-preview'), musicEmbed: $('music-embed'),
    gallerySettingsDialog: $('gallery-settings-dialog'), gallerySettingsConfirm: $('gallery-settings-confirm'),
    photoSettings: $('gallery-photo-settings'), videoSettings: $('gallery-video-settings'), audioSettings: $('gallery-audio-settings'),
    galleryPhotoFormat: $('gallery-photo-format'), galleryPhotoResolution: $('gallery-photo-resolution'),
    galleryVideoFormat: $('gallery-video-format'), galleryVideoQuality: $('gallery-video-quality'),
    galleryAudioFormat: $('gallery-audio-format'), galleryAudioQuality: $('gallery-audio-quality'),
    result: $('result-card'), preview: $('media-preview'), previewPanel: $('preview-panel'), previewToggle: $('preview-toggle'), directLink: $('direct-link'), thumb: $('media-thumb'), thumbPlaceholder: $('thumbnail-placeholder'),
    platform: $('result-platform'), duration: $('result-duration'), title: $('result-title'), author: $('result-author'),
    modeSummary: $('mode-summary'), formatSummary: $('format-summary'), note: $('availability-note'),
    saveOpen: $('save-open'), saveLabel: $('save-label'), saveDialog: $('save-dialog'), saveDialogTitle: $('save-dialog-title'),
    saveSourceInfo: $('save-source-info'), gallerySourceInfo: $('gallery-source-info'),
    galleryVideoHelp: $('gallery-video-help'), galleryAudioHelp: $('gallery-audio-help'), galleryAudioQualityLabel: $('gallery-audio-quality-label'),
    qualityLabel: $('quality-label'), qualitySelect: $('quality-select'), qualityHelp: $('quality-help'), confirmSave: $('confirm-save'),
    formatLabel: $('format-label'), formatSelect: $('format-select'),
    manager: $('download-manager'), managerTitle: $('manager-title'), managerStatus: $('manager-status'), manualDownload: $('manual-download'),
    progress: $('progress-fill'), cancelDownload: $('cancel-download'), retryDownload: $('retry-download'), settingsDialog: $('settings-dialog'),
    customApi: $('custom-api'), settingsSave: $('settings-save'), apiHealth: $('api-health'),
    historyDialog: $('history-dialog'), historyList: $('history-list'), clearHistory: $('clear-history')
  };

  function safeStorageGet(key, fallback = '') { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } }
  function safeStorageSet(key, value) { try { localStorage.setItem(key, value); } catch { /* storage may be disabled */ } }
  function readHistory() {
    try { const value = JSON.parse(safeStorageGet(STORAGE.history, '[]')); return Array.isArray(value) ? value.slice(0, 12) : []; }
    catch { return []; }
  }
  function readPreferences() {
    try {
      const value = JSON.parse(safeStorageGet(STORAGE.prefs, '{}'));
      const current = value?.version === 2;
      return { mode: value?.mode === 'audio' ? 'audio' : 'video', quality: current ? String(value?.quality || 'max') : 'max', videoFormat: current ? String(value?.videoFormat || 'original') : 'original', audioFormat: current ? String(value?.audioFormat || 'original') : 'original', audioQuality: current ? String(value?.audioQuality || 'best') : 'best' };
    } catch { return { mode: 'video', quality: 'max', videoFormat: 'original', audioFormat: 'original', audioQuality: 'best' }; }
  }
  function readPlatformPrefs() {
    try {
      const parsed = JSON.parse(safeStorageGet(STORAGE.platformPrefs, '{}'));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch { return {}; }
  }
  const initialPreferences = readPreferences();
  const state = {
    mode: initialPreferences.mode, busy: false, media: null, candidates: [], apiIndex: -1,
    downloadController: null, inspectController: null, previewOpen: false, selectedQuality: initialPreferences.quality, videoFormat: initialPreferences.videoFormat, audioFormat: initialPreferences.audioFormat, audioQuality: initialPreferences.audioQuality, gallerySettings: null, selectedMedia: new Set(), history: readHistory(), currentTask: 0, lastApiUsed: '', downloadErrors: [], lastDetectedPlatform: ''
  };
  function savePreferences() {
    safeStorageSet(STORAGE.prefs, JSON.stringify({ version: 2, mode: state.mode, quality: state.selectedQuality, videoFormat: state.videoFormat, audioFormat: state.audioFormat, audioQuality: state.audioQuality }));
    const activePlat = state.media?.platform || (ui.url?.value ? platformOf(normaliseUrl(ui.url.value)) : '');
    if (activePlat && activePlat !== 'other') {
      const map = readPlatformPrefs();
      map[activePlat] = { mode: state.mode, quality: state.selectedQuality };
      safeStorageSet(STORAGE.platformPrefs, JSON.stringify(map));
    }
  }
  function saveHistory(item) {
    state.history = [item, ...state.history.filter((entry) => entry.url !== item.url)].slice(0, 12);
    safeStorageSet(STORAGE.history, JSON.stringify(state.history));
    renderHistory();
  }
  function normaliseUrl(value) {
    let text = String(value || '').trim().replace(/^['"]+|['"]+$/g, '');
    if (!text) return '';
    if (!/^https?:\/\//i.test(text)) {
      const m = text.match(/https?:\/\/[^\s<>"']+/i);
      if (m) text = m[0].replace(/[.,;:!?)\]}"']+$/, '');
    }
    for (let step = 0; step < 2; step++) {
      if (!/^https?:\/\//i.test(text)) break;
      try {
        const p = new URL(text);
        const h = p.hostname.toLowerCase().replace(/\.+$/, '');
        if (!/^(?:[a-z0-9-]+\.)*google\.[a-z.]{2,10}$/.test(h)) break;
        let target = '';
        for (const key of ['q', 'url', 'u', 'uddg']) {
          const cand = (p.searchParams.get(key) || '').trim();
          if (/^https?:\/\//i.test(cand)) { target = cand; break; }
        }
        if (!target && p.pathname.startsWith('/amp/s/')) {
          const rest = p.pathname.slice(7).replace(/^\/+/, '');
          if (rest) target = `https://${rest}${p.search || ''}`;
        } else if (!target && p.pathname.startsWith('/amp/')) {
          const rest = p.pathname.slice(5).replace(/^\/+/, '');
          if (rest && rest.split('/')[0].includes('.')) target = `https://${rest}${p.search || ''}`;
        }
        if (!target) break;
        text = target;
      } catch { break; }
    }
    if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
    try { const url = new URL(text); if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) return ''; return url.toString(); }
    catch { return ''; }
  }
  function apiBase(value) {
    const url = normaliseUrl(value);
    if (!url) return '';
    try { const parsed = new URL(url); return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`; }
    catch { return ''; }
  }
  function platformOf(value) {
    try {
      const parsed = new URL(value);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const domain = (name) => host === name || host.endsWith(`.${name}`);
      if (host === 'youtu.be' || domain('youtube.com') || domain('youtube-nocookie.com')) return 'youtube';
      if (host === 'instagr.am' || domain('instagram.com')) return 'instagram';
      if (['fb.watch', 'fb.com', 'fb.me'].includes(host) || domain('facebook.com')) return 'facebook';
      if (domain('tiktok.com')) return 'tiktok';
      if (host === 'x.com' || domain('twitter.com')) return 'twitter';
      if (host === 'redd.it' || domain('reddit.com')) return 'reddit';
      if (domain('vimeo.com')) return 'vimeo';
      if (host === 'pin.it' || domain('pinterest.com')) return 'pinterest';
      if (domain('soundcloud.com')) return 'soundcloud';
      if (domain('spotify.com') || host === 'spotify.link') return 'spotify';
      if (domain('music.apple.com') || domain('itunes.apple.com') || host === 'apple.co') return 'applemusic';
      if (host === 't.me' || domain('telegram.me')) return 'telegram';
      if (domain('threads.net') || domain('threads.com')) return 'threads';
      if (domain('snapchat.com')) return 'snapchat';
      if (host === 'dai.ly' || domain('dailymotion.com')) return 'dailymotion';
      if (host === 'lnkd.in' || domain('linkedin.com')) return 'linkedin';
      if (domain('twitch.tv')) return 'twitch';
      if (domain('bsky.app')) return 'bluesky';
      if (host === 'b23.tv' || domain('bilibili.com') || domain('bilibili.tv')) return 'bilibili';
      if (domain('streamable.com')) return 'streamable';
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && host && host.includes('.') && host !== 'localhost' && !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) && !host.includes(':')) {
        return 'web';
      }
      return 'other';
    } catch { return 'other'; }
  }
  function petikApi(platform) { return platform === 'youtube' ? API_YT : API_SOCIAL; }
  function petikApis(platform) { return platform === 'youtube' ? API_YT_LIST : API_SOCIAL_LIST; }
  function isPetikBase(base) {
    const norm = apiBase(base);
    return API_SOCIAL_LIST.map(apiBase).includes(norm) || API_YT_LIST.map(apiBase).includes(norm);
  }
  // File tokens live in the process that created them. Never follow a stale
  // absolute host returned by an API when the path is a Petik file token.
  function fileUrlForBase(rawUrl, base) {
    const serviceBase = apiBase(base);
    const parsed = new URL(rawUrl, serviceBase || window.location.href);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Protokol URL unduhan tidak valid.');
    }
    if (serviceBase && isPetikBase(serviceBase) && /^\/api\/file\/[^/]+\/?$/.test(parsed.pathname)) {
      return `${serviceBase}${parsed.pathname}`;
    }
    return parsed.toString();
  }
  function candidates(platform) {
    const cobaltList = platform === 'web' ? [] : COBALT_APIS.map(apiBase);
    const entries = [apiBase(safeStorageGet(STORAGE.api)), ...petikApis(platform).map(apiBase), ...cobaltList].filter(Boolean);
    return [...new Set(entries)];
  }
  // Render Free tidur setelah ~15 menit tanpa pemakaian. Anggap sebuah server perlu bangun
  // kalau belum pernah terbukti hidup atau sudah lebih dari 10 menit sejak terakhir.
  const apiReady = {};
  const apiHealthData = {};
  const healthFetchPromises = {};
  function markReady(base, healthData) {
    if (!base) return;
    apiReady[base] = Date.now();
    if (healthData && typeof healthData === 'object') apiHealthData[base] = healthData;
  }
  function activeServerCapabilities() {
    const base = apiBase(state.media?.base || state.lastApiUsed || petikApi(state.media?.platform || 'social'));
    const health = (base && apiHealthData[base]) || null;
    const opts = state.media?.data?.mediaOutputOptions || health?.mediaOutputOptions || null;
    const ffmpegStatus = typeof health?.ffmpegAvailable === 'boolean'
      ? (health.ffmpegAvailable ? 'available' : 'unavailable')
      : 'unknown';
    const ffmpegKnown = ffmpegStatus !== 'unknown';
    const ffmpegAvailable = ffmpegStatus === 'available';
    return { base, opts, ffmpegStatus, ffmpegKnown, ffmpegAvailable };
  }
  function ensureServerCapabilities(base, onUpdated) {
    const clean = apiBase(base);
    if (!clean || apiHealthData[clean]) return Promise.resolve(apiHealthData[clean] || null);
    if (!healthFetchPromises[clean]) {
      healthFetchPromises[clean] = fetch(`${clean}/health`, { headers: { 'Accept': 'application/json' }, signal: timeoutSignal(8000) })
        .then(async (response) => {
          const data = await parseJson(response);
          if (response.ok && data?.status === 'healthy') {
            markReady(clean, data);
            return data;
          }
          return null;
        })
        .catch(() => null)
        .finally(() => { delete healthFetchPromises[clean]; });
    }
    return healthFetchPromises[clean].then((data) => {
      if (data && typeof onUpdated === 'function') onUpdated(data);
      return data;
    });
  }
  function mayBeAsleep(base) { return !apiReady[base] || Date.now() - apiReady[base] > 10 * 60 * 1000; }
  const warmPromises = {};
  // Server YouTube hanya dibangunkan saat tautan YouTube ditempel, supaya jam Render Free tidak terbuang.
  function warmUp(platform = 'social') {
    const base = apiBase(petikApi(platform));
    if (warmPromises[base]) return warmPromises[base];
    if (!mayBeAsleep(base) && apiHealthData[base]) return Promise.resolve();
    warmPromises[base] = fetch(`${base}/health`, { headers: { 'Accept': 'application/json' }, signal: timeoutSignal(100000) })
      .then(async (response) => {
        const data = await parseJson(response);
        if (response.ok && data?.status === 'healthy') markReady(base, data);
      })
      .catch(() => { /* diam saja; Ambil tetap mencoba API berikutnya */ })
      .finally(() => { delete warmPromises[base]; });
    return warmPromises[base];
  }
  function setStatus(message, kind = '') {
    ui.status.hidden = !message;
    ui.status.className = `status-area${kind ? ` ${kind}` : ''}`;
    ui.status.textContent = message || '';
  }
  function setBusy(value, label) {
    state.busy = value;
    ui.ambil.disabled = value;
    ui.ambil.innerHTML = value ? '<span class="spin">◌</span><span>Memeriksa...</span>' : '<span class="button-icon" aria-hidden="true"><svg class="ui-svg ui-svg-sm" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14"/></svg></span><span>Ambil</span>';
    if (label) setStatus(label);
  }
  function renderPlatforms() {
    // SoundCloud, Spotify, and Apple Music stay available through URL detection,
    // but are intentionally omitted from the visible platform-chip list.
    const visible = ['youtube','instagram','facebook','tiktok','twitter','reddit','vimeo','pinterest','telegram','threads','snapchat','dailymotion','linkedin','twitch','bluesky','bilibili','streamable'];
    $('platform-list').innerHTML = visible.map((key) => `<span class="platform-chip">${escapeHtml(LABELS[key])}</span>`).join('');
  }
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }
  function updateDetection() {
    const url = normaliseUrl(ui.url.value);
    const platform = url ? platformOf(url) : 'other';
    ui.detected.textContent = url && platform !== 'other' ? `Terdeteksi: ${LABELS[platform]}` : '';
    if (platform !== 'other' && platform !== state.lastDetectedPlatform) {
      state.lastDetectedPlatform = platform;
      if (!state.busy && !state.media) {
        const saved = readPlatformPrefs()[platform];
        if (saved && (saved.mode === 'audio' || saved.mode === 'video') && saved.mode !== state.mode && typeof setMode === 'function') {
          setMode(saved.mode);
        }
        if (saved && saved.quality) state.selectedQuality = String(saved.quality);
      }
    } else if (platform === 'other') {
      state.lastDetectedPlatform = '';
    }
    if (platform === 'youtube') warmUp('youtube');
  }
  function timeoutSignal(ms) { return AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined; }
  function requestSignal(ms, externalSignal = null) {
    const timed = timeoutSignal(ms);
    if (externalSignal && timed && AbortSignal.any) return AbortSignal.any([externalSignal, timed]);
    return externalSignal || timed;
  }
  async function parseJson(response) { try { return await response.json(); } catch { return null; } }
  async function postJson(url, data, timeout = 45000, externalSignal = null) {
    const timed = timeoutSignal(timeout);
    const signal = externalSignal && timed && AbortSignal.any
      ? AbortSignal.any([externalSignal, timed])
      : (externalSignal || timed);
    const response = await fetch(url, {
      method: 'POST', cache: 'no-store', headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(data), signal
    });
    return { response, data: await parseJson(response) };
  }
  function retryDelay(response, attempt) {
    const retryAfter = Number(response?.headers?.get('Retry-After') || 0);
    return Math.min(5000, Math.max(900, retryAfter > 0 ? retryAfter * 1000 : 900 * attempt));
  }
  function waitForRetry(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException('Dibatalkan', 'AbortError'));
      const timer = setTimeout(done, ms);
      function done() { signal?.removeEventListener('abort', abort); resolve(); }
      function abort() { clearTimeout(timer); reject(new DOMException('Dibatalkan', 'AbortError')); }
      signal?.addEventListener('abort', abort, { once: true });
    });
  }
  async function noembed(url, externalSignal = null) {
    try {
      const response = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(url)}`, { signal: requestSignal(9000, externalSignal) });
      if (!response.ok) return {};
      const data = await response.json();
      return data.error ? {} : { title: data.title || '', author: data.author_name || '', thumbnail: data.thumbnail_url || '' };
    } catch { return {}; }
  }
  function isInspectSuccess(data) { return Boolean(data && data.success === true && data.status === 'ready'); }
  // Render Free can restart mid-request (memory limit). Wait for /health and retry once.
  async function waitForApiRestart(base, externalSignal, maxMs = 80000) {
    const until = Date.now() + maxMs;
    while (Date.now() < until) {
      if (externalSignal?.aborted) return false;
      await new Promise((resolve) => setTimeout(resolve, 4000));
      try {
        const response = await fetch(`${base}/health`, { cache: 'no-store', signal: requestSignal(6000, externalSignal) });
        if (response.ok) return true;
      } catch (error) { if (externalSignal?.aborted) return false; }
    }
    return false;
  }
  async function inspectCandidate(base, url, platform, index, externalSignal = null, retried = false) {
    let response;
    try {
      response = await fetch(`${base}/api/inspect`, {
        method: 'POST', headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }), signal: requestSignal(isPetikBase(base) ? 100000 : 60000, externalSignal)
      });
    } catch (error) {
      if (externalSignal?.aborted) throw error;
      state.inspectNetworkFailure = true;
      if (!retried && platform === 'youtube' && base === apiBase(API_YT)) {
        setStatus('Server API sempat restart. Menunggu server siap lalu mencoba lagi...');
        if (await waitForApiRestart(base, externalSignal)) return inspectCandidate(base, url, platform, index, externalSignal, true);
      }
      return null;
    }
    const data = await parseJson(response);
    if (response.ok && isInspectSuccess(data)) {
      // Route native previews through Petik's byte-range proxy. Safari/iOS needs
      // proper 206 + Content-Range responses for inline playback and seeking.
      if (data.previewUrl) data.previewUrl = `${base}/api/preview?url=${encodeURIComponent(url)}`;
      if (isPetikBase(base)) markReady(base);
      return { kind: 'native', base, index, platform: data.service || platform, data };
    }
    // Keep a useful backend reason when the native API rejects a URL; legacy
    // Cobalt endpoints are identified only by their missing /api/inspect route.
    if (response.status !== 404 && response.status !== 405) {
      const detail = data?.error?.context?.message || data?.error?.message || data?.detail || '';
      return detail ? { kind: 'failure', message: truncateText(detail, 280), base, index, platform } : null;
    }
    try {
      const rootResponse = await fetch(`${base}/`, { headers: { 'Accept': 'application/json' }, signal: requestSignal(9000, externalSignal) });
      if (!rootResponse.ok) return null;
      const root = await parseJson(rootResponse);
      const services = root?.cobalt?.services;
      if (Array.isArray(services) && !services.some((service) => String(service).toLowerCase() === (SERVICE_MAP[platform] || platform))) return null;
      if (!root?.cobalt && !Array.isArray(services)) return null;
      // Ask the legacy extractor for a playable result so the older Cobalt fallback
      // can still supply an inline preview, not only a disabled placeholder card.
      try {
        const legacy = await postJson(`${base}/`, {
          url, videoQuality: 'max', downloadMode: 'auto', filenameStyle: 'pretty', alwaysProxy: true
        }, 90000, externalSignal);
        const payload = legacy.data || {};
        const picker = Array.isArray(payload.picker) ? payload.picker : [];
        const videoItem = picker.find((item) => /video/i.test(String(item.type || '')) && item.url);
        const audioItem = picker.find((item) => /audio/i.test(String(item.type || '')) && item.url);
        const directUrl = ['tunnel', 'redirect'].includes(payload.status) && payload.url ? payload.url : '';
        const audioOnly = platform === 'soundcloud' || /\.(?:mp3|m4a|aac|wav|flac|ogg|opus)(?:$|[?#])/i.test(String(payload.filename || directUrl));
        const rawPreviewUrl = videoItem?.url || (!audioOnly ? directUrl : '');
        const previewUrl = rawPreviewUrl ? new URL(rawPreviewUrl, base).toString() : '';
        const audioAvailable = Boolean(audioItem || audioOnly || payload.audio);
        const videoAvailable = Boolean(videoItem || previewUrl || (payload.status === 'local-processing' && payload.output?.filename));
        if (!legacy.response.ok || !['tunnel', 'redirect', 'picker', 'local-processing'].includes(payload.status) || (!videoAvailable && !audioAvailable)) return null;
        return {
          kind: 'legacy', base, index, platform,
          data: {
            title: payload.title || '', author: payload.author || '', thumbnail: videoItem?.thumb || payload.thumb || '',
            previewUrl, directUrls: { video: videoAvailable && !audioOnly ? previewUrl : '', audio: audioItem?.url ? new URL(audioItem.url, base).toString() : (audioOnly && directUrl ? new URL(directUrl, base).toString() : '') },
            videoOptions: videoAvailable ? DEFAULT_QUALITY : [],
            audioOptions: (audioAvailable || videoAvailable) ? [{ id: 'best', label: 'MP3 · kualitas terbaik' }] : []
          }
        };
      } catch (error) {
        if (externalSignal?.aborted) throw error;
        return null;
      }
    } catch (error) {
      if (externalSignal?.aborted) throw error;
      return null;
    }
  }
  function youtubeId(url) {
    try {
      const parsed = new URL(url);
      if (parsed.hostname.endsWith('youtu.be')) return parsed.pathname.split('/').filter(Boolean)[0] || null;
      const id = parsed.searchParams.get('v');
      if (id) return id;
      return parsed.pathname.match(/\/(?:shorts|embed|live|v)\/([\w-]{6,})/)?.[1] || null;
    } catch { return null; }
  }
  function pipedNormalize(data, mode) {
    const videos = (data.videoStreams || []).filter((item) => item.url && !item.videoOnly).map((item, i) => ({
      id: `piped-video-${i}`, kind: 'video', url: item.url, filename: `${data.title || 'petik'}.${String(item.mimeType || '').includes('webm') ? 'webm' : 'mp4'}`,
      label: item.quality || 'Video', quality: item.quality || 'Video'
    }));
    const audios = (data.audioStreams || []).filter((item) => item.url).map((item, i) => ({
      id: `piped-audio-${i}`, kind: 'audio', url: item.url, filename: `${data.title || 'petik'}.${String(item.mimeType || '').includes('webm') ? 'webm' : 'm4a'}`,
      label: item.quality || 'Audio', quality: item.quality || 'Audio'
    }));
    return { videos, audios, mode };
  }
  async function inspectPiped(url, externalSignal = null) {
    const id = youtubeId(url);
    if (!id) return null;
    for (const base of PIPED_APIS) {
      try {
        const response = await fetch(`${base}/streams/${encodeURIComponent(id)}`, { headers: { 'Accept': 'application/json' }, signal: requestSignal(12000, externalSignal) });
        if (!response.ok) continue;
        const data = await response.json();
        if (data.error) continue;
        const streams = pipedNormalize(data, 'video');
        if (!streams.videos.length && !streams.audios.length) continue;
        return { kind: 'piped', base, index: -1, platform: 'youtube', data, streams };
      } catch { /* move to the next community instance */ }
    }
    return null;
  }
  function formatDuration(seconds) {
    if (!Number.isFinite(Number(seconds)) || Number(seconds) <= 0) return '';
    const value = Math.floor(Number(seconds));
    const hours = Math.floor(value / 3600), minutes = Math.floor((value % 3600) / 60), secs = value % 60;
    return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}` : `${minutes}:${String(secs).padStart(2, '0')}`;
  }
  function currentModeOptions() {
    if (!state.media || state.media.downloadUnavailable || state.media.data?.downloadUnavailable || state.media.kind === 'unsupported') return [];
    if (state.media.kind === 'native' || state.media.kind === 'legacy') {
      return state.mode === 'audio' ? (state.media.data.audioOptions || []) : (state.media.data.videoOptions || []);
    }
    if (state.media.kind === 'piped') {
      return state.mode === 'audio'
        ? state.media.streams.audios.map((item) => ({ id: item.id, label: item.label, item }))
        : state.media.streams.videos.map((item) => ({ id: item.id, label: item.label, item }));
    }
    return [];
  }
  function galleryMediaItems() {
    const data = state.media?.data || {};
    if (Array.isArray(data.mediaItems)) return data.mediaItems;
    return Array.isArray(data.photoItems) ? data.photoItems.map((item) => ({ ...item, type: 'photo', kind: 'image' })) : [];
  }
  function mediaItemId(item, index) {
    return Number(item?.id) || index + 1;
  }
  function renderGallery() {
    const items = galleryMediaItems();
    if (items.length <= 1) {
      ui.galleryPanel.hidden = true;
      ui.galleryGrid.innerHTML = '';
      return;
    }
    ui.galleryPanel.hidden = false;
    const typeOf = (item) => item.type || (item.kind === 'video' ? 'video' : item.kind === 'audio' ? 'audio' : 'photo');
    const photos = items.filter((item) => typeOf(item) === 'photo').length;
    const videos = items.filter((item) => typeOf(item) === 'video').length;
    const audios = items.filter((item) => typeOf(item) === 'audio').length;
    const selectedCount = items.filter((item, index) => state.selectedMedia.has(mediaItemId(item, index))).length;
    const limit = state.media.data.mediaLimit || state.media.data.galleryLimit || 20;
    ui.galleryInfo.textContent = `${items.length} media ditemukan · ${photos} foto · ${videos} video · ${audios} audio. Maksimal ${limit} media per proses.`;
    ui.galleryCount.textContent = `${selectedCount} dari ${items.length} dipilih`;
    const actionableCount = items.filter((item, index) => {
      const type = typeOf(item);
      return state.selectedMedia.has(mediaItemId(item, index)) && (state.mode === 'audio' ? ['video', 'audio'].includes(type) : ['photo', 'video'].includes(type));
    }).length;
    ui.galleryGrid.innerHTML = items.map((item, index) => {
      const id = mediaItemId(item, index);
      const type = typeOf(item);
      const isVideo = type === 'video';
      const isAudio = type === 'audio';
      const selected = state.selectedMedia.has(id);
      const imageUrl = escapeHtml(safeDirectUrl(item.thumbnail || (!isVideo && !isAudio ? item.url : '') || ''));
      const directUrl = appOpenUrl(state.media);
      const directButton = directUrl ? `<a class="gallery-direct-link" href="${escapeHtml(directUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Buka postingan di aplikasi" title="Buka di Aplikasi">↗</a>` : '';
      const mediaPreview = imageUrl
        ? `<img src="${imageUrl}" alt="${isVideo ? 'Thumbnail video' : isAudio ? 'Sampul audio' : 'Foto'} ${index + 1}" loading="lazy" decoding="async">`
        : `<span class="gallery-media-placeholder" aria-hidden="true">${isVideo ? '▶' : isAudio ? '♫' : '▧'}</span>`;
      const duration = (isVideo || isAudio) && Number.isFinite(Number(item.duration)) && Number(item.duration) > 0
        ? `<span class="gallery-duration">${Math.floor(Number(item.duration) / 60)}:${String(Math.floor(Number(item.duration) % 60)).padStart(2, '0')}</span>` : '';
      const typeLabel = isVideo ? 'VIDEO' : isAudio ? 'AUDIO' : 'FOTO';
      return `<div class="gallery-thumb${isVideo ? ' is-video' : isAudio ? ' is-audio' : ' is-photo'}${selected ? ' selected' : ''}" title="${typeLabel} ${index + 1}">
        ${mediaPreview}
        <span class="gallery-number">${index + 1}</span>
        <span class="gallery-type">${typeLabel}</span>
        ${duration}
        <span class="gallery-check" aria-hidden="true">${selected ? '✓' : ''}</span>
        <button class="gallery-preview-trigger" type="button" data-preview-media-index="${id}" aria-label="Pratinjau ${typeLabel.toLowerCase()} ${index + 1}">${isVideo ? '▶' : isAudio ? '♫' : '⌕'}</button>
        ${directButton}
        <input type="checkbox" data-media-index="${id}" aria-label="Pilih ${typeLabel.toLowerCase()} ${index + 1}" ${selected ? 'checked' : ''}>
      </div>`;
    }).join('');
    ui.galleryDownload.textContent = `Atur & unduh ${state.mode === 'audio' ? 'Audio' : 'Video'} terpilih (${actionableCount})`;
    const zipHelp = ui.galleryZip.closest('label')?.querySelector('small');
    if (zipHelp) zipHelp.textContent = state.mode === 'audio'
      ? 'Gabungkan audio mandiri dan audio hasil ekstraksi video. Foto dilewati.'
      : 'Gabungkan foto dan video terpilih. Audio mandiri dilewati.';
    ui.galleryDownload.disabled = actionableCount === 0 || state.busy;
    ui.galleryAll.disabled = selectedCount === items.length || state.busy;
    ui.galleryNone.disabled = selectedCount === 0 || state.busy;
    ui.galleryZip.disabled = state.busy;
  }

  function openGalleryPreview(mediaId) {
    const item = galleryMediaItems().find((candidate, index) => Number(candidate.id) === mediaId || (!candidate.id && index + 1 === mediaId));
    if (!item) return;
    const itemType = item.type || (item.kind === 'video' ? 'video' : item.kind === 'audio' ? 'audio' : 'photo');
    const isVideo = itemType === 'video';
    const isAudio = itemType === 'audio';
    const source = safeDirectUrl(item.directUrl || item.url || item.thumbnail || '');
    if (!source) { setStatus('URL media ini tidak tersedia untuk pratinjau langsung.', 'error'); return; }
    ui.galleryPreviewTitle.textContent = `${isVideo ? 'Pratinjau video' : isAudio ? 'Pratinjau audio' : 'Pratinjau foto'} · ${item.label || `Media ${mediaId}`}`;
    const poster = safeDirectUrl(item.thumbnail || '');
    ui.galleryPreviewContent.innerHTML = isVideo
      ? `<video controls playsinline preload="metadata"${poster ? ` poster="${escapeHtml(poster)}"` : ''}><source src="${escapeHtml(source)}"></video>`
      : isAudio ? `<audio controls preload="metadata" src="${escapeHtml(source)}"></audio>`
      : `<img src="${escapeHtml(source)}" alt="${escapeHtml(item.label || 'Foto Petik')}" loading="eager">`;
    if (!ui.galleryPreviewDialog.open) ui.galleryPreviewDialog.showModal();
  }

  function safeDirectUrl(value) {
    if (typeof value !== 'string' || !value || value.length > 8192) return '';
    try {
      const parsed = new URL(value);
      const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
      const bare = host.replace(/^\[|\]$/g, '');
      if (!['http:', 'https:'].includes(parsed.protocol) || !bare || parsed.username || parsed.password) return '';
      if (bare === 'localhost' || /\.(local|localhost|internal|test|localdomain|lan|corp|intranet)$/.test(bare)) return '';
      if (/^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.)/.test(bare)) return '';
      if (bare.includes(':') && (bare === '::' || bare === '::1' || bare.startsWith('::ffff:') || /^(fe[89ab]|fc|fd|ff)/i.test(bare))) return '';
      return parsed.href;
    } catch { return ''; }
  }
  function safeSpotifyEmbedUrl(value) {
    const safe = safeDirectUrl(value);
    if (!safe) return '';
    try {
      const parsed = new URL(safe);
      return parsed.protocol === 'https:' && parsed.hostname === 'open.spotify.com' && parsed.pathname.startsWith('/embed/') ? parsed.href : '';
    } catch { return ''; }
  }
  function directUrlForMedia(media, mode) {
    const data = media?.data || {};
    let candidate = data.directUrls?.[mode] || '';
    if (!candidate && mode === 'video') candidate = data.previewDirectUrl || '';
    if (!candidate && media?.kind === 'piped') {
      const streams = mode === 'audio' ? media.streams?.audios : media.streams?.videos;
      candidate = streams?.find((item) => item?.url)?.url || '';
    }
    if (!candidate && media?.kind === 'legacy') candidate = mode === 'audio' ? (data.audioDirectUrl || '') : (data.previewUrl || '');
    if (!candidate && media?.kind === 'native' && mode === 'video' && !String(data.previewUrl || '').includes('/api/preview?')) candidate = data.previewUrl || '';
    return safeDirectUrl(candidate);
  }
  // ---- v3.8: buka aplikasi platform & unduhan lewat browser ---------------------
  const PLATFORM_NAMES = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', twitter: 'X', reddit: 'Reddit', vimeo: 'Vimeo', pinterest: 'Pinterest', soundcloud: 'SoundCloud', spotify: 'Spotify', applemusic: 'Apple Music', telegram: 'Telegram', threads: 'Threads', snapchat: 'Snapchat', dailymotion: 'Dailymotion', linkedin: 'LinkedIn', twitch: 'Twitch', bluesky: 'Bluesky', bilibili: 'Bilibili', streamable: 'Streamable' };
  // Tautan postingan asli yang dirapikan agar iOS/Android membukanya di aplikasi (universal link).
  function appOpenUrl(media) {
    const raw = String(media?.url || '').trim();
    if (!/^https?:\/\//i.test(raw)) return '';
    try {
      const u = new URL(raw);
      const host = u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');
      if (host === 'youtu.be') {
        const id = u.pathname.split('/')[1] || '';
        return /^[\w-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : raw;
      }
      if (host === 'youtube.com' || host === 'music.youtube.com') {
        const shorts = u.pathname.match(/^\/(shorts|live)\/([\w-]{11})/);
        if (shorts) return `https://www.youtube.com/${shorts[1]}/${shorts[2]}`;
        const id = u.pathname === '/watch' ? (u.searchParams.get('v') || '') : '';
        if (/^[\w-]{11}$/.test(id)) return `https://www.youtube.com/watch?v=${id}`;
        return raw;
      }
      if (host === 'facebook.com' || host === 'fb.watch') { u.hostname = host === 'fb.watch' ? 'fb.watch' : 'www.facebook.com'; return u.toString(); }
      if (host === 'instagram.com') { u.hostname = 'www.instagram.com'; return u.toString(); }
      if (host === 'x.com' || host === 'twitter.com') { u.hostname = host === 'x.com' ? 'x.com' : 'twitter.com'; return u.toString(); }
      return raw;
    } catch { return ''; }
  }
  function triggerBrowserDownload(url, filename) {
    if (!/^(https?:|blob:)/i.test(String(url || '').trim())) return;
    // Server mengirim Content-Disposition: attachment, jadi browser (Chrome/Safari/lainnya)
    // menangani unduhan lewat daftar unduhannya sendiri.
    const link = document.createElement('a');
    link.href = url;
    if (filename) link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => link.remove(), 1500);
  }
  function showManualDownload(url, filename, label = 'Unduh sekarang') {
    if (!ui.manualDownload || !/^(https?:|blob:)/i.test(String(url || '').trim())) return;
    ui.manualDownload.href = url;
    if (filename) ui.manualDownload.setAttribute('download', filename); else ui.manualDownload.removeAttribute('download');
    ui.manualDownload.textContent = `${label} ↓`;
    ui.manualDownload.hidden = false;
  }
  function renderGalleryDownloadLinks(files, base) {
    if (!ui.galleryLinks) return;
    ui.galleryLinks.replaceChildren();
    const note = document.createElement('p');
    note.className = 'gallery-download-links-note';
    note.textContent = 'Browser membatasi beberapa unduhan otomatis. Ketuk setiap tombol di bawah untuk menyimpan semua item, atau pilih ZIP agar cukup satu unduhan.';
    ui.galleryLinks.appendChild(note);
    files.forEach((file, index) => {
      const link = document.createElement('a');
      link.className = 'gallery-download-link';
      link.href = fileUrlForBase(file.url, base);
      link.download = file.filename || `petik-media-${index + 1}`;
      link.rel = 'noopener';
      link.textContent = `Unduh ${index + 1}/${files.length} · ${file.filename || `Media ${index + 1}`}`;
      ui.galleryLinks.appendChild(link);
    });
    ui.galleryLinks.hidden = files.length === 0;
  }
  function startProgressPolling(base, url, mode, signal) {
    let stopped = false;
    let lastStage = '';
    const tick = async () => {
      if (stopped || signal?.aborted) return;
      try {
        const response = await fetch(`${base}/api/progress?url=${encodeURIComponent(url)}&mode=${mode === 'audio' ? 'audio' : 'video'}`, { cache: 'no-store', signal: requestSignal(5000, signal) });
        if (response.ok && !stopped) {
          const data = await response.json();
          if (data?.label && data.stage !== 'idle') {
            const pct = Number.isFinite(data.percent) ? ` ${Math.round(data.percent)}%` : '';
            ui.managerStatus.textContent = `${data.label}${data.stage === 'downloading' ? pct : ''}...`;
            const stageWidth = { queued: 6, preparing: 10, downloading: 14, merging: 90, finalizing: 95, ready: 100 }[data.stage] || 10;
            const width = data.stage === 'downloading' && Number.isFinite(data.percent) ? 14 + data.percent * 0.74 : stageWidth;
            if (width >= parseFloat(ui.progress.style.width || '0')) ui.progress.style.width = `${Math.min(100, width)}%`;
            lastStage = data.stage;
          }
        }
      } catch { /* polling bersifat tambahan; abaikan galat jaringan */ }
      if (!stopped) setTimeout(tick, 1500);
    };
    setTimeout(tick, 1200);
    return () => { stopped = true; };
  }

  function resolveDirectLink(media, mode) {
    let linkMode = mode;
    let url = directUrlForMedia(media, linkMode);
    if (!url) {
      const otherMode = mode === 'audio' ? 'video' : 'audio';
      url = directUrlForMedia(media, otherMode);
      if (url) linkMode = otherMode;
    }
    return url ? { url, mode: linkMode } : null;
  }

  function renderMedia() {
    const media = state.media;
    if (!media) { ui.result.hidden = true; return; }
    const data = media.data || {};
    const options = currentModeOptions();
    const galleryItems = Array.isArray(data.mediaItems) ? data.mediaItems : (data.photoItems || []);
    const typeOf = (item) => item.type || (item.kind === 'video' ? 'video' : item.kind === 'audio' ? 'audio' : 'photo');
    const singleItem = galleryItems.length === 1 ? galleryItems[0] : null;
    const singleType = singleItem ? typeOf(singleItem) : '';
    const isMultiMedia = galleryItems.length > 1;
    ui.result.hidden = false;
    ui.platform.textContent = LABELS[media.platform] || 'Media';
    ui.duration.textContent = formatDuration(data.duration || singleItem?.duration || 0);
    ui.title.textContent = data.title || 'Tautan siap diproses';
    ui.author.textContent = data.author ? `Oleh ${data.author}` : '';

    const singleDirect = singleItem ? safeDirectUrl(singleItem.directUrl || singleItem.url || '') : '';
    const canNativeHls = Boolean(ui.preview && typeof ui.preview.canPlayType === 'function' && (
      ui.preview.canPlayType('application/vnd.apple.mpegurl') || ui.preview.canPlayType('application/x-mpegURL')
    ));
    const hlsPreview = canNativeHls ? safeDirectUrl(data.previewHlsUrl || '') : '';
    const primaryVideoPreview = media.platform === 'web'
      ? (data.previewUrl || data.previewDirectUrl || hlsPreview)
      : (data.previewDirectUrl || data.previewUrl || hlsPreview);
    const videoSource = media.previewFailed ? '' : safeDirectUrl(media.previewOverride || primaryVideoPreview || media.previewUrl || (singleType === 'video' ? singleDirect : ''));
    const imageSource = singleType === 'photo' ? singleDirect : '';
    const audioSource = singleType === 'audio' ? singleDirect : (!singleItem && state.mode === 'audio' ? safeDirectUrl(data.directUrls?.audio || '') : '');
    const embedSource = media.platform === 'spotify' ? safeSpotifyEmbedUrl(data.embedUrl || '') : '';
    const previewKind = imageSource ? 'image' : audioSource ? 'audio' : videoSource ? 'video' : embedSource ? 'embed' : '';
    const previewSource = imageSource || audioSource || videoSource;
    const canPreview = Boolean(previewSource || embedSource);
    ui.musicEmbed.hidden = previewKind !== 'embed' || !state.previewOpen;
    if (previewKind === 'embed' && state.previewOpen) {
      if (ui.musicEmbed.getAttribute('src') !== embedSource) ui.musicEmbed.src = embedSource;
    } else {
      ui.musicEmbed.removeAttribute('src');
    }

    ui.preview.hidden = previewKind !== 'video' || !state.previewOpen;
    ui.imagePreview.hidden = previewKind !== 'image' || !state.previewOpen;
    ui.audioPreview.hidden = previewKind !== 'audio' || !state.previewOpen;
    ui.previewPanel.hidden = !canPreview || !state.previewOpen;
    if (previewKind === 'video') {
      if (ui.preview.getAttribute('src') !== previewSource) {
        ui.preview.pause?.();
        ui.preview.src = previewSource;
        ui.preview.preload = 'none';
      }
      if (data.thumbnail || singleItem?.thumbnail) ui.preview.poster = safeDirectUrl(data.thumbnail || singleItem.thumbnail) || '';
      if (state.previewOpen) { ui.preview.preload = 'metadata'; ui.preview.load?.(); }
      else ui.preview.pause?.();
      ui.imagePreview.removeAttribute('src');
      ui.audioPreview.pause?.(); ui.audioPreview.removeAttribute('src'); ui.audioPreview.load?.();
    } else if (previewKind === 'image') {
      if (ui.imagePreview.getAttribute('src') !== previewSource) ui.imagePreview.src = previewSource;
      ui.preview.pause?.(); ui.preview.removeAttribute('src'); ui.preview.removeAttribute('poster'); ui.preview.load?.();
      ui.audioPreview.pause?.(); ui.audioPreview.removeAttribute('src'); ui.audioPreview.load?.();
    } else if (previewKind === 'audio') {
      if (ui.audioPreview.getAttribute('src') !== previewSource) { ui.audioPreview.src = previewSource; ui.audioPreview.load?.(); }
      if (state.previewOpen) ui.audioPreview.preload = 'metadata';
      else ui.audioPreview.pause?.();
      ui.preview.pause?.(); ui.preview.removeAttribute('src'); ui.preview.removeAttribute('poster'); ui.preview.load?.();
      ui.imagePreview.removeAttribute('src');
    } else {
      ui.preview.pause?.(); ui.preview.removeAttribute('src'); ui.preview.removeAttribute('poster'); ui.preview.load?.();
      ui.audioPreview.pause?.(); ui.audioPreview.removeAttribute('src'); ui.audioPreview.load?.();
      ui.imagePreview.removeAttribute('src');
    }
    ui.previewToggle.hidden = !canPreview;
    ui.previewToggle.textContent = state.previewOpen ? 'Sembunyikan pratinjau' : 'Tampilkan pratinjau';
    ui.previewToggle.setAttribute('aria-expanded', String(state.previewOpen));

    const thumbnail = safeDirectUrl(data.thumbnail || singleItem?.thumbnail || (singleType === 'photo' ? singleDirect : ''));
    if (thumbnail) { ui.thumb.src = thumbnail; ui.thumb.hidden = false; ui.thumbPlaceholder.hidden = true; }
    else { ui.thumb.removeAttribute('src'); ui.thumb.hidden = true; ui.thumbPlaceholder.hidden = false; }

    const externalMusicUrl = ['spotify','applemusic'].includes(media.platform) ? media.url : '';
    const directLink = externalMusicUrl ? { url: externalMusicUrl } : appOpenUrl(media) ? { url: appOpenUrl(media) } : null;
    if (directLink) {
      const platformName = PLATFORM_NAMES[media.platform] || 'aplikasi';
      ui.directLink.href = directLink.url;
      ui.directLink.hidden = false;
      ui.directLink.textContent = `Buka di ${platformName} ↗`;
      ui.directLink.setAttribute('aria-label', `Buka postingan di aplikasi ${platformName}`);
    } else {
      ui.directLink.removeAttribute('href');
      ui.directLink.hidden = true;
    }

    if (['spotify', 'applemusic'].includes(media.platform)) {
      ui.modeSummary.textContent = data.previewOnly ? 'Preview resmi tersedia' : 'Pemutar resmi tersedia';
      ui.formatSummary.textContent = 'Audio';
      ui.note.textContent = media.platform === 'spotify'
        ? 'Putar melalui pemutar resmi Spotify. Simpan Audio membuka lagu di Spotify; penyimpanan offline tetap dilakukan di aplikasi Spotify.'
        : 'Preview disediakan oleh Apple Music. Simpan Audio membuka lagu di Apple Music; preview tidak dapat diekspor sebagai file.';
    } else if (media.kind === 'unsupported' || media.downloadUnavailable || data.downloadUnavailable) {
      ui.modeSummary.textContent = 'Unduhan tidak tersedia';
      ui.formatSummary.textContent = 'Preview saja';
      ui.note.textContent = `${media.error || data.description || 'Server unduhan belum mendukung media ini.'}${directLink ? ' Kamu masih bisa membuka postingannya di aplikasi.' : ''}`;
    } else if (media.kind === 'native') {
      ui.modeSummary.textContent = state.mode === 'audio' ? `${options.length} pilihan audio tersedia` : `${options.length} pilihan kualitas video tersedia`;
      ui.formatSummary.textContent = state.mode === 'audio' ? 'Audio' : 'Video';
      ui.note.textContent = options.length
        ? 'Kualitas dipilih saat kamu menekan Simpan. Daftar mengikuti format yang tersedia dari sumber.'
        : `Format ${state.mode === 'audio' ? 'audio' : 'video'} tidak tersedia dari tautan ini. ${directLink ? 'Buka postingannya lewat tombol di bawah.' : 'Belum ada format yang bisa disimpan.'}`;
    } else if (media.kind === 'legacy') {
      ui.modeSummary.textContent = options.length ? `${options.length} pilihan ${state.mode === 'audio' ? 'audio' : 'video'} tersedia` : `Format ${state.mode === 'audio' ? 'audio' : 'video'} tidak tersedia`;
      ui.formatSummary.textContent = state.mode === 'audio' ? 'Audio' : 'Video';
      ui.note.textContent = options.length
        ? 'API cadangan kompatibel Cobalt akan memproses format saat kamu menekan Simpan.'
        : 'API cadangan mengenali tautan, tetapi tidak menyediakan media pada mode yang dipilih.';
    } else if (media.kind === 'piped') {
      ui.modeSummary.textContent = `${options.length} stream ${state.mode === 'audio' ? 'audio' : 'video'} tersedia`;
      ui.formatSummary.textContent = state.mode === 'audio' ? 'Audio' : 'Video';
      ui.note.textContent = options.length ? 'Stream berasal dari server Piped cadangan. Ketersediaan dan kualitas bergantung pada sumber.' : 'Tidak ada stream untuk mode yang dipilih.';
    }

    if (isMultiMedia) {
      const photos = galleryItems.filter((item) => typeOf(item) === 'photo').length;
      const videos = galleryItems.filter((item) => typeOf(item) === 'video').length;
      const audios = galleryItems.filter((item) => typeOf(item) === 'audio').length;
      ui.modeSummary.textContent = `${galleryItems.length} media dalam Carousel`;
      ui.formatSummary.textContent = 'Foto · Video · Audio';
      ui.note.textContent = state.mode === 'audio'
        ? `${photos} foto · ${videos} video · ${audios} audio. Mode Audio melewati foto, mengekstrak suara dari video, dan menyertakan audio mandiri.`
        : `${photos} foto · ${videos} video · ${audios} audio. Mode Video mengunduh foto dan video melalui Carousel; suara tetap melekat pada video.`;
    } else if (singleType === 'photo') {
      ui.modeSummary.textContent = '1 foto tersedia';
      ui.formatSummary.textContent = 'Foto';
      ui.note.textContent = 'Foto siap dipratinjau dan disimpan. Pengaturan format dan resolusi tersedia sebelum unduhan.';
    } else if (singleType === 'video') {
      ui.modeSummary.textContent = '1 video tersedia';
      ui.formatSummary.textContent = state.mode === 'audio' ? 'Audio' : 'Video';
      ui.note.textContent = state.mode === 'audio'
        ? 'Mode Audio mengekstrak trek suara dari video. Jika video tidak memiliki audio, Petik akan memberi tahu tanpa membuat file kosong.'
        : 'Video siap dipratinjau dan disimpan bersama audionya jika disediakan oleh sumber.';
    } else if (singleType === 'audio') {
      ui.modeSummary.textContent = '1 audio tersedia';
      ui.formatSummary.textContent = 'Audio';
      ui.note.textContent = 'Audio siap dipratinjau dan disimpan.';
    }

    const hasGalleryVideo = galleryItems.some((item) => typeOf(item) === 'video');
    const hasGalleryAudio = galleryItems.some((item) => typeOf(item) === 'audio');
    const hasGalleryPhoto = galleryItems.some((item) => typeOf(item) === 'photo');
    const hasVideoOptions = (data.videoOptions || []).length > 0 || media.kind === 'piped' && (media.streams?.videos || []).length > 0;
    const hasAudioOptions = (data.audioOptions || []).length > 0 || media.kind === 'piped' && (media.streams?.audios || []).length > 0;
    const canUseVideoMode = hasVideoOptions || hasGalleryVideo || hasGalleryPhoto;
    const canUseAudioMode = hasAudioOptions || hasGalleryVideo || hasGalleryAudio;
    const onlyStandalonePhoto = singleType === 'photo';
    const modeChoices = canUseVideoMode || canUseAudioMode;
    ui.modeTabs.hidden = onlyStandalonePhoto || !modeChoices;
    ui.videoTab.hidden = !canUseVideoMode;
    ui.audioTab.hidden = !canUseAudioMode;
    ui.videoTab.classList.toggle('active', state.mode === 'video');
    ui.audioTab.classList.toggle('active', state.mode === 'audio');
    ui.videoTab.setAttribute('aria-selected', String(state.mode === 'video'));
    ui.audioTab.setAttribute('aria-selected', String(state.mode === 'audio'));

    const singleCanUseGallery = Boolean(singleItem && media.base && (singleType === 'photo' || !options.length));
    const musicCatalog = ['spotify', 'applemusic'].includes(media.platform);
    const canSave = musicCatalog || (!isMultiMedia && media.kind !== 'unsupported' && !media.downloadUnavailable && !data.downloadUnavailable
      && (singleCanUseGallery || options.length > 0));
    ui.saveLabel.textContent = musicCatalog || singleType === 'audio' || state.mode === 'audio' ? 'Simpan Audio' : singleType === 'photo' ? 'Simpan Foto' : 'Simpan Video';
    ui.saveOpen.hidden = !canSave;
    ui.saveOpen.disabled = !canSave || state.busy;
    renderGallery();
  }
  async function cobaltPreview(url, platform, signal) {
    for (const base of COBALT_APIS.map(apiBase).filter(Boolean)) {
      try {
        const rootResponse = await fetch(`${base}/`, { headers: { 'Accept': 'application/json' }, signal: requestSignal(9000, signal) });
        if (!rootResponse.ok) continue;
        const root = await parseJson(rootResponse);
        const services = root?.cobalt?.services;
        if (Array.isArray(services) && !services.some((service) => String(service).toLowerCase() === (SERVICE_MAP[platform] || platform))) continue;
        const result = await postJson(`${base}/`, { url, videoQuality: '720', downloadMode: 'auto', filenameStyle: 'pretty', alwaysProxy: false }, 60000, signal);
        const payload = result.data || {};
        const picker = Array.isArray(payload.picker) ? payload.picker : [];
        const videoItem = picker.find((item) => /video/i.test(String(item.type || '')) && item.url);
        const direct = ['tunnel', 'redirect'].includes(payload.status) && payload.url ? payload.url : '';
        const isAudio = /\.(?:mp3|m4a|aac|wav|flac|ogg|opus)(?:$|[?#])/i.test(String(payload.filename || direct));
        const raw = videoItem?.url || (!isAudio ? direct : '');
        if (raw) return new URL(raw, base).toString();
      } catch { /* coba server Cobalt berikutnya */ }
    }
    return '';
  }
  // Dipanggil hanya saat pratinjau dari API Petik tidak ada / tidak bisa diputar.
  // Urutan API untuk Ambil dan Simpan tidak berubah.
  async function tryCobaltPreview(media) {
    if (!media || media.previewFallbackTried || media.kind !== 'native' || ['soundcloud','spotify','applemusic'].includes(media.platform)) return;
    media.previewFallbackTried = true;
    media.previewNote = 'Pratinjau dari Petik tidak bisa diputar, mencoba pratinjau cadangan...';
    renderMedia();
    const found = await cobaltPreview(media.url, media.originalPlatform || media.platform, requestSignal(75000));
    if (state.media !== media) return;
    if (found) {
      media.previewOverride = found;
      media.data.directUrls = { ...(media.data.directUrls || {}), video: safeDirectUrl(found) };
      media.previewFailed = false;
      media.previewNote = 'Memakai pratinjau cadangan dari Cobalt.';
    } else {
      media.previewNote = 'Pratinjau video tidak tersedia. Tombol Simpan tetap bisa dicoba.';
    }
    renderMedia();
  }
  ui.preview.addEventListener('error', () => {
    const media = state.media;
    if (!media || !ui.preview.getAttribute('src') || ui.preview.hidden) return;
    if (media.previewOverride) {
      media.previewOverride = '';
      media.previewFailed = true;
      media.previewNote = 'Pratinjau cadangan juga tidak dapat diputar di browser ini.';
      renderMedia();
      return;
    }
    // Prefer CDN preview to save Render outbound. If it cannot play in this
    // browser, retry once through Petik's Range-aware proxy before Cobalt.
    if (media.data?.previewDirectUrl && media.data?.previewUrl && !media.directPreviewFailed) {
      media.directPreviewFailed = true;
      media.data.previewDirectUrl = '';
      media.previewFailed = false;
      renderMedia();
      return;
    }
    if (media.platform === 'web' && media.data?.previewUrl && !media.proxyPreviewFailed) {
      media.proxyPreviewFailed = true;
      media.data.previewUrl = '';
      if (media.data.previewDirectUrl || media.data.previewHlsUrl) {
        media.previewFailed = false;
        renderMedia();
        return;
      }
    }
    media.previewFailed = true;
    renderMedia();
    if (media.platform !== 'web') tryCobaltPreview(media);
  });
  function switchMode(mode) {
    if (!['video', 'audio'].includes(mode)) return;
    state.mode = mode;
    if (state.media?.platform === 'soundcloud' && mode === 'video') {
      state.mode = 'audio';
    }
    savePreferences();
    renderMedia();
  }
  function resetForNewRequest() {
    state.inspectController?.abort();
    state.downloadController?.abort();
    state.inspectController = null;
    state.downloadController = null;
    state.busy = false;
    state.media = null;
    state.lastTunnelError = '';
    state.selectedMedia = new Set();
    state.candidates = [];
    state.apiIndex = -1;
    if (ui.saveDialog.open) ui.saveDialog.close();
    if (ui.galleryPreviewDialog?.open) ui.galleryPreviewDialog.close();
    if (ui.gallerySettingsDialog?.open) ui.gallerySettingsDialog.close();
    state.gallerySettings = null;
    ui.result.hidden = true;
    ui.galleryPanel.hidden = true;
    ui.galleryGrid.innerHTML = '';
    if (ui.galleryLinks) { ui.galleryLinks.replaceChildren(); ui.galleryLinks.hidden = true; }
    ui.galleryZip.checked = false;
    ui.modeTabs.hidden = false; ui.videoTab.hidden = false; ui.audioTab.hidden = false;
    ui.saveOpen.hidden = true;
    ui.saveOpen.disabled = true;
    setStatus('');
    ui.manager.hidden = true;
    ui.managerTitle.textContent = 'Menyiapkan unduhan';
    ui.managerStatus.textContent = 'Menunggu tautan baru...';
    ui.cancelDownload.hidden = true;
    ui.retryDownload.hidden = true;
    ui.progress.style.width = '0%';
    if (ui.preview) {
      ui.preview.pause?.();
      ui.preview.removeAttribute('src');
      ui.preview.removeAttribute('poster');
      ui.preview.hidden = true;
      ui.previewPanel.hidden = true;
      ui.previewToggle.hidden = true;
      ui.previewToggle.textContent = 'Tampilkan pratinjau';
      ui.previewToggle.setAttribute('aria-expanded', 'false');
      ui.directLink.hidden = true;
      ui.directLink.removeAttribute('href');
      ui.preview.load?.();
    }
    if (ui.musicEmbed) { ui.musicEmbed.removeAttribute('src'); ui.musicEmbed.hidden = true; }
    ui.thumb.removeAttribute('src');
    ui.thumb.hidden = true;
    ui.thumbPlaceholder.hidden = false;
    ui.ambil.disabled = false;
    ui.ambil.innerHTML = '<span class="button-icon" aria-hidden="true"><svg class="ui-svg ui-svg-sm" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14"/></svg></span><span>Ambil</span>';
  }

  async function takeLink(rawUrl = ui.url.value) {
    const taskId = ++state.currentTask;
    resetForNewRequest();
    const url = normaliseUrl(rawUrl);
    if (!url) { setStatus('Masukkan tautan http atau https yang valid.', 'error'); return; }
    const platform = platformOf(url);
    if (platform === 'other') { setStatus('Platform pada tautan ini belum dikenali Petik.', 'error'); return; }

    const controller = new AbortController();
    state.inspectController = controller;
    setBusy(true, 'Memeriksa media dan layanan API...');
    const firstBase = candidates(platform)[0];
    if (isPetikBase(firstBase) && mayBeAsleep(firstBase)) setStatus('Server Petik sedang bangun, biasanya 30–60 detik. Mohon tunggu...');
    const metaPromise = ['spotify','applemusic'].includes(platform) ? Promise.resolve({}) : noembed(url, controller.signal);
    state.candidates = candidates(platform);
    try {
      let found = null;
      let lastInspectError = '';
      state.inspectNetworkFailure = false;
      for (let index = 0; index < state.candidates.length; index++) {
        if (taskId !== state.currentTask) return;
        const result = await inspectCandidate(state.candidates[index], url, platform, index, controller.signal);
        if (result?.kind === 'failure') { lastInspectError = result.message; continue; }
        if (result) { found = result; break; }
      }
      if (!found && platform === 'youtube') found = await inspectPiped(url, controller.signal);
      if (taskId !== state.currentTask) return;

      if (!found) {
        const meta = await metaPromise;
        if (taskId !== state.currentTask) return;
        if (platform === 'youtube') {
          const id = youtubeId(url);
          state.media = {
            kind: 'unsupported', platform, url, index: -1,
            error: 'YouTube belum didukung oleh server unduhan yang tersedia. Preview tetap ditampilkan, tetapi tombol Simpan tidak tersedia.' + (lastInspectError ? ' Alasan dari server: ' + lastInspectError : (state.inspectNetworkFailure ? ' Server API tidak merespons (kemungkinan restart karena memori). Tunggu sekitar 1 menit lalu coba lagi.' : '')),
            data: {
              title: meta.title || 'Video YouTube', author: meta.author || '',
              thumbnail: meta.thumbnail || (id ? `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg` : ''),
              videoOptions: [], audioOptions: []
            }
          };
          renderMedia();
          setStatus(state.media.error, 'error');
          saveHistory({ url, title: state.media.data.title, service: LABELS[platform], at: Date.now() });
        } else {
          const lower = lastInspectError.toLowerCase();
          let helpful = lastInspectError;
          if (/cloudflare/.test(lower)) {
            helpful = lastInspectError;
          } else if (/private|login|sign in|403|401|not available|deleted/.test(lower)) {
            helpful = 'Konten tidak bisa diakses sebagai postingan publik tanpa login, atau platform sedang membatasi server Petik.';
          } else if (/429|rate limit|too many requests/.test(lower)) {
            helpful = 'Platform sedang membatasi permintaan. Tunggu sebentar, lalu coba lagi.';
          } else if (/unsupported|not supported/.test(lower)) {
            helpful = 'Jenis konten ini belum didukung extractor gratis yang tersedia.';
          } else if (/timeout|timed out/.test(lower)) {
            helpful = 'Platform terlalu lama merespons. Coba lagi beberapa saat.';
          }
          setStatus(helpful || 'Belum ada API yang berhasil memeriksa tautan ini. Pastikan postingan publik, lalu coba lagi.', 'error');
        }
        return;
      }

      if (found.kind === 'piped') {
        const bestPreview = [...(found.streams.videos || [])].sort((a, b) => {
          const qa = Number(String(a.quality).match(/\d+/)?.[0] || 0);
          const qb = Number(String(b.quality).match(/\d+/)?.[0] || 0);
          return qb - qa;
        })[0];
        found.data = {
          title: found.data.title || '', author: found.data.uploader || found.data.uploaderName || '',
          duration: found.data.duration || 0, thumbnail: found.data.thumbnailUrl || found.data.thumbnail || '',
          previewUrl: bestPreview?.url || ''
        };
      }
      if (found.data) {
        found.data.title = found.data.title || '';
        found.data.author = found.data.author || '';
        found.data.thumbnail = found.data.thumbnail || '';
        if (!found.data.thumbnail && platform === 'youtube') {
          const id = youtubeId(url);
          if (id) found.data.thumbnail = `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;
        }
      }
      const inspectedItems = found.data?.mediaItems || found.data?.photoItems || [];
      const hasGalleryVideoOrPhoto = inspectedItems.some((item) => !['audio'].includes(item.type || (item.kind === 'audio' ? 'audio' : item.kind === 'video' ? 'video' : 'photo')));
      const hasGalleryAudioOnly = inspectedItems.length > 0 && inspectedItems.every((item) => (item.type || (item.kind === 'audio' ? 'audio' : item.kind === 'video' ? 'video' : 'photo')) === 'audio');
      if (found.platform === 'applemusic' && found.data?.directUrls?.audio) {
        state.mode = 'audio';
      } else if (found.platform === 'soundcloud' || hasGalleryAudioOnly || (found.data && !(found.data.videoOptions || []).length && (found.data.audioOptions || []).length && !hasGalleryVideoOrPhoto)) {
        state.mode = 'audio';
      } else if (hasGalleryVideoOrPhoto || (found.data && (found.data.videoOptions || []).length)) {
        state.mode = 'video';
      }
      state.media = { ...found, url, originalPlatform: platform };
      state.selectedMedia = new Set((found.data?.mediaItems || found.data?.photoItems || []).map((item, index) => Number(item.id) || index + 1));
      state.apiIndex = found.index;
      state.lastApiUsed = found.base || 'Piped';
      renderMedia();
      if (state.media.kind === 'native' && state.media.platform !== 'web' && !state.media.data.previewUrl && !state.media.data.previewHlsUrl && (state.media.data.videoOptions || []).length) tryCobaltPreview(state.media);
      const hasVideo = found.kind === 'piped' ? found.streams.videos.length > 0 : (found.data?.videoOptions || []).length > 0;
      const hasAudio = found.kind === 'piped' ? found.streams.audios.length > 0 : (found.data?.audioOptions || []).length > 0;
      const galleryItems = found.data?.mediaItems || found.data?.photoItems || [];
      const hasGalleryMedia = galleryItems.length > 0;
      if (!hasVideo && !hasAudio && !hasGalleryMedia) {
        if (platform === 'spotify' || platform === 'applemusic') {
          setStatus(platform === 'spotify'
            ? 'Tautan Spotify dikenali. Metadata berhasil dibaca; Spotify tidak menyediakan file audio unduhan langsung melalui jalur ini.'
            : (found.data?.directUrls?.audio ? 'Metadata Apple Music berhasil dibaca. Pratinjau resmi tersedia; file penuh tidak diunduh dari katalog Apple Music.' : 'Metadata Apple Music berhasil dibaca. Pratinjau atau file audio belum tersedia untuk tautan ini.'), 'success');
        } else if (platform === 'youtube') {
          state.media.kind = 'unsupported';
          state.media.error = 'YouTube belum didukung oleh server unduhan yang tersedia. Preview tetap ditampilkan, tetapi tombol Simpan tidak tersedia.';
          renderMedia();
          setStatus(state.media.error, 'error');
        } else {
          setStatus('Tautan dikenali, tetapi API tidak menemukan format video maupun audio yang bisa disimpan.', 'error');
        }
      } else if (hasGalleryMedia && !hasVideo && !hasAudio) {
        const counts = found.data.mediaCounts || { photos: galleryItems.filter((item) => item.type === 'photo').length, videos: galleryItems.filter((item) => item.type === 'video').length, audios: galleryItems.filter((item) => item.type === 'audio').length };
        setStatus(`Media berhasil ditemukan: ${counts.photos || 0} foto, ${counts.videos || 0} video, dan ${counts.audios || 0} audio.`, 'success');
      } else {
        setStatus('Media berhasil diperiksa. Pilih format yang tersedia, lalu Simpan.', 'success');
      }
      saveHistory({ url, title: found.data?.title || LABELS[platform], service: LABELS[platform], at: Date.now() });
      metaPromise.then((meta) => {
        if (state.currentTask !== taskId || state.media?.url !== url || !state.media.data) return;
        if (!state.media.data.title && meta.title) state.media.data.title = meta.title;
        if (!state.media.data.author && meta.author) state.media.data.author = meta.author;
        if (!state.media.data.thumbnail && meta.thumbnail) state.media.data.thumbnail = meta.thumbnail;
        renderMedia();
        if (meta.title) saveHistory({ url, title: meta.title, service: LABELS[platform], at: Date.now() });
      });
    } catch (error) {
      if (taskId !== state.currentTask) return;
      if (error?.name === 'AbortError') setStatus('Pemeriksaan API melewati batas waktu. Coba lagi atau gunakan API lain di Pengaturan.', 'error');
      else setStatus(error?.message || 'Koneksi ke API gagal. Coba tautan lagi.', 'error');
    } finally {
      if (taskId === state.currentTask) {
        setBusy(false);
        state.inspectController = null;
      }
    }
  }
  function qualityOptions() {
    if (!state.media || state.media.downloadUnavailable || state.media.data?.downloadUnavailable || state.media.kind === 'unsupported') return [];
    if (state.media.kind === 'native') {
      const key = state.mode === 'audio' ? 'audioOptions' : 'videoOptions';
      return state.media.data[key] || [];
    }
    if (state.media.kind === 'piped') {
      const streams = state.mode === 'audio' ? state.media.streams.audios : state.media.streams.videos;
      return streams.map((item) => ({ id: item.id, label: item.label, item }));
    }
    if (state.media.kind === 'legacy') return currentModeOptions();
    return [];
  }
  function activeSavePolicy(overrideFormat) {
    const P = window.PetikFormatPolicy;
    if (!P || !state.media) return null;
    const caps = activeServerCapabilities();
    if (state.mode === 'audio') {
      return P.resolveAudioPolicy(state.media, caps, overrideFormat || state.audioFormat, state.audioQuality);
    }
    return P.resolveVideoPolicy(state.media, caps, overrideFormat || state.videoFormat, state.selectedQuality);
  }
  function activeQualityOptions() {
    if (state.media?.kind === 'piped') {
      const streams = state.mode === 'audio' ? state.media.streams.audios : state.media.streams.videos;
      return streams.map((item) => ({ id: item.id, label: item.label, item }));
    }
    const policy = activeSavePolicy(ui.formatSelect && !ui.formatSelect.hidden && ui.formatSelect.value ? ui.formatSelect.value : '');
    if (policy) {
      return state.mode === 'audio' ? policy.outputBitrates : policy.outputQualities;
    }
    return qualityOptions();
  }

  function renderSaveDialogForPolicy(overrideFormat) {
    if (!state.media) return;
    const isPiped = state.media.kind === 'piped';
    const policy = activeSavePolicy(overrideFormat);
    const canConvert = state.media.kind === 'native';
    const caps = activeServerCapabilities();
    if (canConvert && caps.ffmpegStatus === 'unknown' && caps.base) {
      ensureServerCapabilities(caps.base, () => {
        if (ui.saveDialog.open) renderSaveDialogForPolicy(ui.formatSelect.value);
      });
    }
    if (ui.saveSourceInfo) {
      const lines = policy && policy.summaryLines ? policy.summaryLines : [];
      ui.saveSourceInfo.textContent = lines.join('\n');
      ui.saveSourceInfo.hidden = !lines.length;
    }
    if (state.mode === 'audio') {
      ui.saveDialogTitle.textContent = 'Simpan audio';
      ui.formatLabel.textContent = 'Format audio';
      ui.qualityLabel.textContent = 'Kualitas / bitrate audio';
      const fmts = policy ? policy.outputFormats : [{ id: 'original', label: 'Format asli' }];
      ui.formatLabel.hidden = isPiped;
      ui.formatSelect.hidden = isPiped;
      ui.formatSelect.innerHTML = fmts.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('');
      ui.formatSelect.value = policy ? policy.selectedFormat : fmts[0].id;
      const showBr = isPiped ? true : (policy ? policy.showBitrate : true);
      ui.qualityLabel.hidden = !showBr;
      ui.qualitySelect.hidden = !showBr;
      const qOpts = isPiped ? activeQualityOptions() : (policy ? policy.outputBitrates : [{ id: 'best', label: 'Asli / terbaik yang tersedia' }]);
      ui.qualitySelect.innerHTML = qOpts.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`).join('');
      const selBr = isPiped ? String(qOpts[0]?.id || 'best') : (policy ? policy.selectedBitrate : String(qOpts[0]?.id || 'best'));
      ui.qualitySelect.value = qOpts.some((o) => String(o.id) === selBr) ? selBr : String(qOpts[0]?.id || 'best');
      ui.qualityHelp.textContent = policy ? policy.helpText : '';
    } else {
      ui.saveDialogTitle.textContent = 'Simpan video';
      ui.formatLabel.textContent = 'Format video';
      ui.qualityLabel.textContent = 'Resolusi video';
      const fmts = policy ? policy.outputFormats : [{ id: 'original', label: 'Format asli' }];
      ui.formatLabel.hidden = isPiped;
      ui.formatSelect.hidden = isPiped;
      ui.formatSelect.innerHTML = fmts.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('');
      ui.formatSelect.value = policy ? policy.selectedFormat : fmts[0].id;
      ui.qualityLabel.hidden = false;
      ui.qualitySelect.hidden = false;
      const qOpts = isPiped ? activeQualityOptions() : (policy ? policy.outputQualities : qualityOptions());
      ui.qualitySelect.innerHTML = qOpts.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`).join('');
      const selQ = isPiped ? String(qOpts[0]?.id || 'max') : (policy ? policy.selectedQuality : 'max');
      ui.qualitySelect.value = qOpts.some((o) => String(o.id) === selQ) ? selQ : String(qOpts[0]?.id || 'max');
      ui.qualityHelp.textContent = policy ? policy.helpText : '';
    }
  }

  function openSaveDialog() {
    if (!state.media) return;
    const musicPlatform = ['spotify', 'applemusic'].includes(state.media.platform) ? state.media.platform : '';
    if (musicPlatform) {
      const providerName = musicPlatform === 'spotify' ? 'Spotify' : 'Apple Music';
      ui.saveDialogTitle.textContent = 'Simpan Audio';
      ui.qualityLabel.textContent = 'Penyimpanan melalui layanan resmi';
      ui.qualityLabel.hidden = false;
      ui.qualitySelect.hidden = true;
      ui.formatLabel.hidden = true;
      ui.formatSelect.hidden = true;
      if (ui.saveSourceInfo) ui.saveSourceInfo.hidden = true;
      ui.qualityHelp.textContent = musicPlatform === 'spotify'
        ? 'Petik tidak dapat mengekspor audio dari streaming Spotify. Tombol berikut membuka lagu di Spotify agar kamu dapat menyimpannya ke koleksi atau mengunduh offline melalui aplikasi resmi sesuai akunmu.'
        : 'Preview Apple Music hanya untuk streaming dan tidak boleh disimpan sebagai file. Tombol berikut membuka lagu di Apple Music agar kamu dapat menambahkannya ke pustaka atau mengunduh offline melalui aplikasi resmi.';
      ui.confirmSave.textContent = `Buka ${providerName}`;
      ui.confirmSave.disabled = false;
      ui.saveDialog.showModal();
      return;
    }
    const options = activeQualityOptions();
    if (!options.length) { setStatus(`Tidak ada ${state.mode === 'audio' ? 'audio' : 'video'} yang tersedia dari tautan ini.`, 'error'); return; }
    ui.confirmSave.textContent = 'Unduh sekarang';
    renderSaveDialogForPolicy();
    ui.confirmSave.disabled = false;
    if (!ui.saveDialog.open) ui.saveDialog.showModal();
  }
  ui.formatSelect.addEventListener('change', () => {
    if (ui.saveDialog.open) renderSaveDialogForPolicy(ui.formatSelect.value);
  });
  function truncateText(text, max) {
    const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!max || s.length <= max) return s;
    const cut = s.slice(0, max - 1).replace(/\s+\S*$/, '').replace(/[.,;:\-–—(]+$/, '').trim();
    return `${cut || s.slice(0, max - 1).trim()}…`;
  }
  function humanizePetikError(raw) {
    const s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    if (/error\.api\.youtube\.login|sign in to confirm|anti-bot|bot-check/i.test(s)) {
      return 'YouTube membatasi unduhan otomatis lewat pemeriksaan login/anti-bot';
    }
    if (/error\.api\.youtube\.decipher/i.test(s)) {
      return 'server cadangan belum bisa membaca stream YouTube ini';
    }
    if (/error\.api\.youtube\.restricted/i.test(s)) {
      return 'video YouTube dibatasi (usia/login/privat)';
    }
    if (/error\.api\.rate\.limit|HTTP\s*429/i.test(s)) {
      return 'batas laju server tercapai (HTTP 429)';
    }
    if (/error\.api\.content\.video\.unavailable/i.test(s)) {
      return 'video tidak tersedia atau sudah dihapus';
    }
    return truncateText(s, 180);
  }
  function cobaltRequestBody(url, mode, quality, outputFormat = 'original', audioQuality = 'best') {
    // Cobalt's current schema uses audioFormat/audioBitrate; `format` and
    // `audioQuality` are Petik-native names and cause HTTP 400 on strict instances.
    const body = {
      url,
      downloadMode: mode === 'audio' ? 'audio' : 'auto',
      filenameStyle: 'pretty',
      alwaysProxy: true
    };
    if (mode === 'audio') {
      body.audioFormat = ['mp3', 'ogg', 'wav', 'opus'].includes(String(outputFormat).toLowerCase())
        ? String(outputFormat).toLowerCase() : 'best';
      if (['320', '256', '128'].includes(String(audioQuality))) body.audioBitrate = String(audioQuality);
    } else {
      const allowedQualities = new Set(['max', '4320', '2160', '1440', '1080', '720', '480', '360', '240', '144']);
      body.videoQuality = allowedQualities.has(String(quality)) ? String(quality) : 'max';
    }
    return body;
  }
  function cobaltErrorDescription(data) {
    const error = data?.error;
    const parts = [
      error?.code,
      error?.context?.message,
      error?.message,
      typeof error === 'string' ? error : '',
      data?.message
    ].filter(Boolean);
    const joined = [...new Set(parts.map((part) => truncateText(part, 140)))].join(' · ');
    return humanizePetikError(joined);
  }
  function rememberDownloadError(label, detail) {
    const item = `${label}: ${humanizePetikError(detail) || 'tidak ada detail error'}`;
    state.downloadErrors ||= [];
    if (!state.downloadErrors.includes(item)) state.downloadErrors.push(item);
    state.downloadErrors = state.downloadErrors.slice(-5);
    state.lastTunnelError = truncateText(state.downloadErrors.join(' | '), 480);
  }
  function isCobaltBase(base) {
    const norm = apiBase(base);
    return Boolean(norm) && COBALT_APIS.map(apiBase).includes(norm);
  }
  function isDefinitiveServerError(text) {
    return /melebihi batas|di luar batas|durasi melebihi|hasil konversi|konversi media|melewati batas waktu/i.test(String(text || ''));
  }
  async function getTunnelFromBase(base, url, mode, quality, outputFormat = 'original', audioQuality = 'best', allowLegacy = true, signal = null) {
    const downloadTimeout = platformOf(url) === 'youtube' ? 300000 : 180000;
    const requestBody = { url, mode, quality, format: outputFormat, audioQuality };
    let result = null;
    // Render Free / upstream extractors can briefly return 429 or 5xx between
    // consecutive mode changes. Retry the same API once before abandoning it,
    // except on definitive size/duration/transcode errors.
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        result = await postJson(`${base}/api/download`, requestBody, downloadTimeout, signal);
        const errMsg = cobaltErrorDescription(result?.data);
        if (
          result.response.ok
          || isDefinitiveServerError(errMsg)
          || ![408, 425, 429, 500, 502, 503, 504].includes(result.response.status)
          || attempt === 2
        ) break;
        await waitForRetry(retryDelay(result.response, attempt), signal);
      } catch (error) {
        if (signal?.aborted || error?.name === 'AbortError') throw error;
        if (attempt === 2) {
          rememberDownloadError(`${new URL(base).hostname} API`, `Koneksi gagal: ${truncateText(error?.message || error, 140)}`);
          return null;
        }
        await waitForRetry(900 * attempt, signal);
      }
    }
    if (result?.response.ok && result.data?.status === 'tunnel' && result.data.url) {
      state.lastTunnelError = '';
      state.primaryDownloadError = '';
      return result.data;
    }
    const apiMessage = cobaltErrorDescription(result?.data);
    const nativeDetail = result
      ? (apiMessage || `HTTP ${result.response.status}`)
      : 'API tidak mengembalikan respons.';
    if (!state.primaryDownloadError && !isCobaltBase(base)) {
      state.primaryDownloadError = nativeDetail;
    }
    rememberDownloadError(`${new URL(base).hostname}`, nativeDetail);
    // Only try the legacy Cobalt route when the native route is genuinely absent.
    if (!allowLegacy || !result || ![404, 405].includes(result.response.status)) return null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const legacyBody = cobaltRequestBody(url, mode, quality, outputFormat, audioQuality);
        const legacy = await postJson(`${base}/`, legacyBody, downloadTimeout, signal);
        if (legacy.response.ok && legacy.data?.url && ['tunnel', 'redirect'].includes(legacy.data.status)) {
          state.lastTunnelError = '';
          return legacy.data;
        }
        const detail = cobaltErrorDescription(legacy.data)
          || (legacy.data?.status === 'local-processing' ? 'respons membutuhkan pemrosesan lokal yang belum didukung Petik' : 'respons tidak menyediakan URL unduhan');
        rememberDownloadError(`${new URL(base).hostname} Cobalt`, detail || `HTTP ${legacy.response.status}`);
        if (![408, 425, 429, 500, 502, 503, 504].includes(legacy.response.status) || attempt === 2) break;
        await waitForRetry(retryDelay(legacy.response, attempt), signal);
      } catch (error) {
        if (signal?.aborted || error?.name === 'AbortError') throw error;
        rememberDownloadError(`${new URL(base).hostname} Cobalt`, `Koneksi gagal: ${truncateText(error?.message || error, 140)}`);
        if (attempt === 2) break;
        await waitForRetry(900 * attempt, signal);
      }
    }
    return null;
  }
  function showManager(show, title = 'Menyiapkan unduhan', status = '') {
    ui.manager.hidden = !show;
    ui.cancelDownload.hidden = !show;
    if (show) {
      ui.retryDownload.hidden = true;
      if (ui.manualDownload) ui.manualDownload.hidden = true;
      if (ui.galleryLinks) { ui.galleryLinks.replaceChildren(); ui.galleryLinks.hidden = true; }
    }
    if (title) ui.managerTitle.textContent = title;
    if (status) ui.managerStatus.textContent = status;
    if (show) ui.progress.style.width = '4%';
  }
  async function downloadSelected() {
    const media = state.media;
    if (!media || state.busy) return;
    if (['spotify', 'applemusic'].includes(media.platform)) {
      const providerName = media.platform === 'spotify' ? 'Spotify' : 'Apple Music';
      const target = media.url;
      ui.saveDialog.close();
      let opened = null;
      try { opened = window.open(target, '_blank', 'noopener,noreferrer'); } catch { /* tab baru mungkin dibatasi browser */ }
      setStatus(opened
        ? `Petik tidak mengekspor audio streaming ${providerName}. Lagu dibuka di layanan resmi; gunakan fitur pustaka atau unduhan offline di aplikasinya.`
        : `Browser memblokir tab baru. Gunakan tombol Buka di ${providerName} pada kartu lagu; penyimpanan audio dilakukan melalui aplikasi resminya.`, opened ? 'success' : 'error');
      return;
    }
    if (!activeQualityOptions().length) return;
    const taskId = state.currentTask;
    state.lastTunnelError = '';
    state.primaryDownloadError = '';
    state.downloadErrors = [];
    const selectedId = ui.qualitySelect.hidden ? (state.mode === 'audio' ? 'best' : 'max') : (ui.qualitySelect.value || (state.mode === 'audio' ? 'best' : 'max'));
    if (state.mode === 'audio') state.audioQuality = selectedId;
    else state.selectedQuality = selectedId;
    savePreferences();
    const option = activeQualityOptions().find((item) => String(item.id) === selectedId) || activeQualityOptions()[0];
    const outputFormat = ui.formatSelect.hidden ? 'original' : (ui.formatSelect.value || 'original');
    const audioQuality = state.mode === 'audio' ? selectedId : 'best';
    if (state.mode === 'audio') state.audioFormat = outputFormat; else state.videoFormat = outputFormat;
    if (state.mode === 'audio') state.audioQuality = audioQuality;
    ui.saveDialog.close();
    state.busy = true;
    const controller = new AbortController(); state.downloadController = controller;
    ui.saveOpen.disabled = true;
    showManager(true, state.mode === 'audio' ? 'Mengunduh audio' : 'Mengunduh video', 'Meminta media dari server...');
    try {
      if (media.kind === 'piped') {
        const stream = option.item;
        ui.managerStatus.textContent = 'Menyerahkan tautan stream ke browser...';
        showManualDownload(stream.url, stream.filename);
        triggerBrowserDownload(stream.url, stream.filename);
        ui.progress.style.width = '100%';
        ui.managerStatus.textContent = 'Tautan diserahkan langsung ke browser. Browser menangani pemutaran atau penyimpanan sesuai dukungan sumber.';
      } else {
        let downloaded = false;
        let start = media.index >= 0 ? media.index : 0;
        for (let index = start; index < state.candidates.length; index++) {
          if (controller.signal.aborted) throw new DOMException('Dibatalkan', 'AbortError');
          const base = state.candidates[index];
          ui.managerStatus.textContent = `Memproses melalui API ${index + 1} dari ${state.candidates.length}...`;
          const stopPolling = startProgressPolling(base, media.url, state.mode, controller.signal);
          let result;
          try { result = await getTunnelFromBase(base, media.url, state.mode, state.mode === 'audio' ? 'best' : selectedId, outputFormat, audioQuality, true, controller.signal); }
          finally { stopPolling(); }
          if (!result?.url) {
            if (!isCobaltBase(base) && isDefinitiveServerError(state.primaryDownloadError)) break;
            continue;
          }
          const targetUrl = fileUrlForBase(result.url, base);
          const fallbackExt = outputFormat !== 'original' ? outputFormat : (state.mode === 'audio' ? 'm4a' : 'mp4');
          const fileName = result.filename || `petik-${state.mode}.${fallbackExt}`;
          // Unduhan ditangani browser (Chrome/Safari/lainnya) lewat daftar unduhannya sendiri.
          ui.progress.style.width = '100%';
          ui.managerStatus.textContent = 'Siap. Unduhan dikirim ke browser; periksa daftar unduhan browser atau aplikasi File. Jika tidak mulai, tekan Unduh sekarang.';
          showManualDownload(targetUrl, fileName);
          triggerBrowserDownload(targetUrl, fileName);
          downloaded = true;
          break;
        }
        if (!downloaded && media.platform === 'youtube' && !isDefinitiveServerError(state.primaryDownloadError)) {
          if (controller.signal.aborted) throw new DOMException('Dibatalkan', 'AbortError');
          const piped = await inspectPiped(media.url, controller.signal);
          if (controller.signal.aborted) throw new DOMException('Dibatalkan', 'AbortError');
          if (piped) {
            const streams = state.mode === 'audio' ? piped.streams.audios : piped.streams.videos;
            const upper = Number(selectedId);
            const ranked = [...streams].sort((a, b) => {
              const qa = Number(String(a.quality).match(/\d+/)?.[0] || 0);
              const qb = Number(String(b.quality).match(/\d+/)?.[0] || 0);
              return qb - qa;
            });
            const chosen = Number.isFinite(upper) && upper > 0
              ? ranked.filter((item) => Number(String(item.quality).match(/\d+/)?.[0] || 0) <= upper).at(0)
              : ranked[0];
            if (chosen?.url) {
              ui.managerStatus.textContent = 'Menyerahkan stream YouTube cadangan ke browser...';
              showManualDownload(chosen.url, chosen.filename);
              triggerBrowserDownload(chosen.url, chosen.filename);
              downloaded = true;
            }
          }
        }
        if (!downloaded) {
          const diagnostics = state.primaryDownloadError || (state.downloadErrors?.length ? state.downloadErrors.join(' | ') : state.lastTunnelError);
          const detail = diagnostics ? ` (${truncateText(diagnostics, 260)})` : '';
          throw new Error(`Semua server gagal memproses media saat ini${detail}. Coba lagi beberapa saat lagi.`);
        }
      }
      setStatus('Permintaan unduhan selesai. Periksa folder Unduhan atau aplikasi File.', 'success');
    } catch (error) {
      if (taskId !== state.currentTask) return;
      if (media.platform === 'youtube' && error?.name !== 'AbortError') {
        const rawReason = state.primaryDownloadError || state.lastTunnelError || error?.message || 'Kesalahan unduhan tidak diketahui.';
        const reason = state.primaryDownloadError ? truncateText(state.primaryDownloadError, 220) : humanizePetikError(rawReason);
        const isMissingFile = /HTTP\s*404|not found|berkas.*tidak ditemukan/i.test(reason);
        const message = isMissingFile
          ? 'Server YouTube tidak menemukan berkas unduhan yang baru disiapkan (HTTP 404). Preview tetap tersedia. Tekan Coba lagi untuk meminta berkas baru.'
          : `Unduhan YouTube gagal disiapkan: ${reason}. Preview tetap tersedia; kamu bisa mencoba lagi beberapa saat lagi.`;
        state.lastTunnelError = '';
        ui.manager.hidden = false;
        ui.managerStatus.textContent = message;
        ui.retryDownload.hidden = false;
        setStatus(message, 'error');
      } else {
        if (error?.name === 'AbortError') setStatus('Permintaan unduhan dibatalkan.', 'error');
        else setStatus(error?.message || 'Unduhan gagal. Coba lagi.', 'error');
        ui.managerStatus.textContent = error?.message || (error?.name === 'AbortError' ? 'Permintaan dibatalkan.' : 'Unduhan gagal.');
        ui.retryDownload.hidden = false;
      }
    } finally {
      if (taskId === state.currentTask) {
        state.busy = false; state.downloadController = null;
        ui.saveOpen.disabled = !qualityOptions().length && !galleryMediaItems().length;
        ui.cancelDownload.hidden = true;
        if (ui.manager.hidden) ui.retryDownload.hidden = true;
      }
    }
  }
  function filterSelectByAllowed(selectEl, allowedValues, maxNumeric) {
    if (!selectEl) return;
    const allowSet = Array.isArray(allowedValues) && allowedValues.length
      ? new Set(allowedValues.map((v) => String(v).toLowerCase()))
      : null;
    let firstValid = null;
    Array.from(selectEl.options || []).forEach((opt) => {
      const val = String(opt.value || '').toLowerCase();
      const isSafeDefault = val === 'original' || val === 'max' || val === 'best';
      let ok = true;
      if (allowSet && !allowSet.has(val) && !isSafeDefault) ok = false;
      if (ok && Number.isFinite(maxNumeric) && maxNumeric > 0 && /^\d+$/.test(val)) {
        if (Number(val) > maxNumeric) ok = false;
      }
      opt.hidden = !ok;
      opt.disabled = !ok;
      if (ok && firstValid === null) firstValid = opt.value;
    });
    const curOpt = selectEl.options[selectEl.selectedIndex];
    if ((!curOpt || curOpt.disabled) && firstValid !== null) {
      selectEl.value = firstValid;
    }
  }

  function renderGalleryPolicy(eligible, types, overrideAudioFormat) {
    const P = window.PetikFormatPolicy;
    const caps = activeServerCapabilities();
    const srvOpts = caps.opts;
    const photoSides = eligible
      .filter((it) => (it.type || (it.kind === 'video' ? 'video' : it.kind === 'audio' ? 'audio' : 'photo')) === 'photo')
      .map((it) => Math.max(Number(it.width || 0), Number(it.height || 0)))
      .filter((s) => Number.isFinite(s) && s > 0);
    const maxPhotoSide = photoSides.length ? Math.max(...photoSides) : 0;
    filterSelectByAllowed(ui.galleryPhotoFormat, caps.ffmpegAvailable ? srvOpts?.photoFormats : ['original'], 0);
    filterSelectByAllowed(ui.galleryPhotoResolution, caps.ffmpegAvailable ? srvOpts?.photoMaxSidePixels : ['max'], maxPhotoSide);

    const summaryLines = [];
    if (P) {
      if (state.mode === 'audio') {
        const aPolicy = P.resolveGalleryPolicy(eligible, 'audio', caps, {
          audioFormat: overrideAudioFormat || state.audioFormat,
          audioQuality: state.audioQuality
        });
        ui.galleryAudioFormat.innerHTML = aPolicy.outputFormats.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('');
        ui.galleryAudioFormat.value = aPolicy.selectedFormat;
        ui.galleryAudioQuality.innerHTML = aPolicy.outputBitrates.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('');
        ui.galleryAudioQuality.value = aPolicy.selectedBitrate;
        ui.galleryAudioQuality.hidden = !aPolicy.showBitrate;
        if (ui.galleryAudioQualityLabel) ui.galleryAudioQualityLabel.hidden = !aPolicy.showBitrate;
        if (ui.galleryAudioHelp) ui.galleryAudioHelp.textContent = aPolicy.helpText;
        summaryLines.push(...(aPolicy.summaryLines || []));
      } else if (types.has('video')) {
        const vPolicy = P.resolveGalleryPolicy(eligible, 'video', caps, {
          videoFormat: state.videoFormat,
          videoQuality: state.selectedQuality
        });
        ui.galleryVideoFormat.innerHTML = vPolicy.outputFormats.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('');
        ui.galleryVideoFormat.value = vPolicy.selectedFormat;
        ui.galleryVideoQuality.innerHTML = vPolicy.outputQualities.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('');
        ui.galleryVideoQuality.value = vPolicy.selectedQuality;
        if (ui.galleryVideoHelp) ui.galleryVideoHelp.textContent = vPolicy.helpText;
        summaryLines.push(...(vPolicy.summaryLines || []));
      }
    }
    if (ui.gallerySourceInfo) {
      ui.gallerySourceInfo.textContent = summaryLines.join('\n');
      ui.gallerySourceInfo.hidden = !summaryLines.length;
    }
  }

  let lastGalleryEligible = [];
  let lastGalleryTypes = new Set();

  function openGallerySettings() {
    const selected = galleryMediaItems().filter((item, index) => state.selectedMedia.has(mediaItemId(item, index)));
    if (!selected.length) { setStatus('Pilih minimal satu media.', 'error'); return; }
    const typeOf = (item) => item.type || (item.kind === 'video' ? 'video' : item.kind === 'audio' ? 'audio' : 'photo');
    const eligible = selected.filter((item) => state.mode === 'audio' ? ['video', 'audio'].includes(typeOf(item)) : ['photo', 'video'].includes(typeOf(item)));
    if (!eligible.length) {
      setStatus(state.mode === 'audio' ? 'Pilihan terpilih tidak berisi video atau audio untuk diunduh.' : 'Pilihan terpilih tidak berisi foto atau video untuk diunduh.', 'error');
      return;
    }
    const types = new Set(eligible.map(typeOf));
    lastGalleryEligible = eligible;
    lastGalleryTypes = types;
    const caps = activeServerCapabilities();
    if (caps.ffmpegStatus === 'unknown' && caps.base) {
      ensureServerCapabilities(caps.base, () => {
        if (ui.gallerySettingsDialog.open) openGallerySettings();
      });
    }
    renderGalleryPolicy(eligible, types);
    ui.photoSettings.hidden = state.mode !== 'video' || !types.has('photo');
    ui.videoSettings.hidden = state.mode !== 'video' || !types.has('video');
    ui.audioSettings.hidden = state.mode !== 'audio' || !(types.has('video') || types.has('audio'));
    if (!ui.gallerySettingsDialog.open) ui.gallerySettingsDialog.showModal();
  }
  ui.galleryAudioFormat.addEventListener('change', () => {
    if (ui.gallerySettingsDialog.open && lastGalleryEligible.length) {
      renderGalleryPolicy(lastGalleryEligible, lastGalleryTypes, ui.galleryAudioFormat.value);
    }
  });

  function confirmGallerySettings() {
    state.gallerySettings = {
      photoFormat: ui.galleryPhotoFormat.value, photoResolution: ui.galleryPhotoResolution.value,
      videoFormat: ui.galleryVideoFormat.value, videoQuality: ui.galleryVideoQuality.value,
      audioFormat: ui.galleryAudioFormat.value, audioQuality: ui.galleryAudioQuality.value
    };
    if (state.mode === 'audio') {
      state.audioFormat = state.gallerySettings.audioFormat;
      state.audioQuality = state.gallerySettings.audioQuality;
    } else {
      state.videoFormat = state.gallerySettings.videoFormat;
      state.selectedQuality = state.gallerySettings.videoQuality;
    }
    savePreferences();
    ui.gallerySettingsDialog.close();
    downloadGallerySelection();
  }

  async function downloadGallerySelection() {
    const media = state.media;
    if (!media || state.busy || !media.base) return;
    const indices = [...state.selectedMedia].filter((value) => Number.isInteger(value) && value > 0).sort((a, b) => a - b);
    if (!indices.length) { setStatus('Pilih minimal satu media.', 'error'); return; }
    const taskId = state.currentTask;
    const controller = new AbortController();
    state.downloadController = controller;
    state.busy = true;
    let individualLinksReady = false;
    renderGallery();
    if (ui.saveOpen) ui.saveOpen.disabled = true;
    const modeLabel = state.mode === 'audio' ? 'audio' : 'foto dan video';
    showManager(true, ui.galleryZip.checked ? `Mengemas ${modeLabel} menjadi ZIP` : `Menyiapkan ${modeLabel}`, 'Meminta media dari server...');
    try {
      ui.managerStatus.textContent = state.mode === 'audio'
        ? 'Mengambil audio mandiri dan mengekstrak trek suara dari video terpilih...'
        : media.platform === 'threads' ? 'Mengambil foto dan video Threads dari halaman publik...' : 'Mengambil foto dan video terpilih dari sumber...';
      const result = await postJson(`${media.base}/api/gallery/download`, { url: media.url, indices, mode: state.mode, zip: ui.galleryZip.checked, ...(state.gallerySettings || {}) }, 300000, controller.signal);
      if (!result.response.ok) {
        const detail = result.data?.error?.context?.message || result.data?.error?.message || `Server mengembalikan HTTP ${result.response.status}.`;
        throw new Error(detail);
      }
      if (result.data?.status === 'tunnel' && result.data.url) {
        const zipUrl = fileUrlForBase(result.data.url, media.base);
        const zipName = result.data.filename || 'petik-media.zip';
        ui.progress.style.width = '100%';
        ui.managerStatus.textContent = 'Arsip ZIP siap. Unduhan dikirim ke browser; jika tidak mulai, tekan Unduh sekarang.';
        showManualDownload(zipUrl, zipName, 'Unduh ZIP');
        triggerBrowserDownload(zipUrl, zipName);
        if (Number(result.data.failedCount) > 0) ui.managerStatus.textContent += ` ${result.data.failedCount} media gagal; item yang berhasil tetap disimpan.`;
      } else if (result.data?.status === 'ready' && Array.isArray(result.data.files) && result.data.files.length) {
        const files = result.data.files;
        ui.progress.style.width = '100%';
        if (files.length === 1) {
          const fileUrl = fileUrlForBase(files[0].url, media.base);
          const fileName = files[0].filename || 'petik-media';
          showManualDownload(fileUrl, fileName);
          triggerBrowserDownload(fileUrl, fileName);
          ui.managerStatus.textContent = 'Satu media diserahkan ke browser.';
        } else {
          renderGalleryDownloadLinks(files, media.base);
          ui.managerStatus.textContent = `${files.length} berkas sudah siap. Ketuk tombol setiap berkas di bawah untuk menyimpannya satu per satu.`;
          individualLinksReady = true;
        }
        if (Number(result.data.failedCount) > 0) ui.managerStatus.textContent += ` ${result.data.failedCount} media gagal; item yang berhasil tetap disimpan.`;
      } else {
        throw new Error('Server tidak mengembalikan berkas media.');
      }
      if (taskId === state.currentTask) setStatus(Number(result.data?.failedCount) > 0
        ? `${individualLinksReady ? 'Berkas siap disimpan' : 'Sebagian media berhasil diproses'}; ${result.data.failedCount} item gagal. File yang berhasil tetap tersedia.`
        : individualLinksReady
          ? `${result.data.files.length} berkas siap. Ketuk tombol unduh masing-masing di daftar.`
          : 'Unduhan media dikirim ke browser. Periksa folder Unduhan atau aplikasi File.', Number(result.data?.failedCount) > 0 ? 'error' : 'success');
    } catch (error) {
      if (taskId !== state.currentTask) return;
      setStatus(error?.name === 'AbortError' ? 'Unduhan media dibatalkan.' : (error?.message || 'Unduhan media gagal.'), 'error');
      ui.managerStatus.textContent = error?.message || 'Unduhan media gagal.';
      ui.retryDownload.hidden = true;
    } finally {
      if (taskId === state.currentTask) {
        state.busy = false; state.downloadController = null;
        renderGallery();
        ui.saveOpen.disabled = !qualityOptions().length && !galleryMediaItems().length;
        ui.cancelDownload.hidden = true;
      }
    }
  }

  function renderHistory() {
    if (!state.history.length) {
      ui.historyList.innerHTML = '<li class="dialog-help">Belum ada tautan di riwayat perangkat ini.</li>';
    } else {
      ui.historyList.innerHTML = state.history.map((item, index) => `<li><button class="history-item" type="button" data-history-index="${index}"><strong>${escapeHtml(item.title || item.service || 'Media')}</strong><span>${escapeHtml(item.service || '')} · ${escapeHtml(item.url)}</span></button></li>`).join('');
    }
  }
  function showDialog(dialog) { if (!dialog.open) dialog.showModal(); }

  ui.form.addEventListener('submit', (event) => { event.preventDefault(); takeLink(); });
  ui.url.addEventListener('input', updateDetection);
  ui.clearUrl.addEventListener('click', () => {
    ui.url.value = '';
    updateDetection();
    ui.url.focus();
  });
  async function readClipboardText() {
    const clipboard = navigator.clipboard;
    if (!clipboard) throw new Error('Clipboard API tidak tersedia di browser ini.');
    let readTextError = null;
    if (typeof clipboard.readText === 'function') {
      try {
        const value = String(await clipboard.readText() || '').trim();
        if (value) return value;
      } catch (error) { readTextError = error; }
    }
    // Safari/iOS can expose read() even when readText() is denied or returns empty.
    if (typeof clipboard.read === 'function') {
      try {
        const items = await clipboard.read();
        for (const item of items || []) {
          const type = (item.types || []).find((candidate) => String(candidate).toLowerCase() === 'text/plain');
          if (!type) continue;
          const blob = await item.getType(type);
          const value = String(await blob.text() || '').trim();
          if (value) return value;
        }
      } catch (error) { if (!readTextError) readTextError = error; }
    }
    if (readTextError) throw readTextError;
    return '';
  }
  ui.paste.addEventListener('click', async () => {
    // Focus synchronously inside the trusted tap, before invoking the permissioned API.
    try { ui.url.focus({ preventScroll: true }); } catch { ui.url.focus(); }
    try {
      const clipboardText = await readClipboardText();
      if (!clipboardText) {
        setStatus('Clipboard kosong atau tidak berisi teks. Salin tautan, lalu tekan Tempel lagi atau gunakan Paste bawaan browser.', 'error');
        return;
      }
      // Only replace the previous link after a successful clipboard read.
      ui.url.value = clipboardText;
      updateDetection();
      setStatus('', '');
    } catch {
      setStatus('Browser tidak memberi izin membaca clipboard. Tautan lama tetap dipertahankan; gunakan Paste bawaan iPhone pada kolom, lalu coba Tempel lagi.', 'error');
    }
  });
  ui.videoTab.addEventListener('click', () => switchMode('video'));
  ui.audioTab.addEventListener('click', () => switchMode('audio'));
  ui.saveOpen.addEventListener('click', () => {
    const items = galleryMediaItems();
    if (items.length === 1) {
      const item = items[0];
      const type = item.type || (item.kind === 'video' ? 'video' : item.kind === 'audio' ? 'audio' : 'photo');
      if (type === 'photo' || type === 'audio' || !qualityOptions().length) {
        state.selectedMedia = new Set([Number(item.id) || 1]);
        openGallerySettings();
        return;
      }
    }
    openSaveDialog();
  });
  ui.previewToggle.addEventListener('click', () => {
    if (!state.media) return;
    state.previewOpen = !state.previewOpen;
    renderMedia();
  });
  ui.confirmSave.addEventListener('click', downloadSelected);
  ui.cancelDownload.addEventListener('click', () => state.downloadController?.abort());
  ui.retryDownload.addEventListener('click', () => { ui.retryDownload.hidden = true; openSaveDialog(); });
  ui.galleryGrid.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-preview-media-index]');
    if (!trigger) return;
    event.preventDefault();
    event.stopPropagation();
    openGalleryPreview(Number(trigger.dataset.previewMediaIndex));
  });
  $('gallery-preview-close').addEventListener('click', () => ui.galleryPreviewDialog.close());
  ui.galleryPreviewDialog.addEventListener('close', () => { ui.galleryPreviewContent.replaceChildren(); });
  ui.galleryGrid.addEventListener('change', (event) => {
    const checkbox = event.target.closest('[data-media-index]');
    if (!checkbox) return;
    const index = Number(checkbox.dataset.mediaIndex);
    if (checkbox.checked) state.selectedMedia.add(index); else state.selectedMedia.delete(index);
    renderGallery();
  });
  ui.galleryAll.addEventListener('click', () => {
    state.selectedMedia = new Set(galleryMediaItems().map((item, index) => mediaItemId(item, index)));
    renderGallery();
  });
  ui.galleryNone.addEventListener('click', () => { state.selectedMedia.clear(); renderGallery(); });
  ui.galleryDownload.addEventListener('click', openGallerySettings);
  ui.gallerySettingsConfirm.addEventListener('click', confirmGallerySettings);
  async function checkOneApi(label, base) {
    try {
      const response = await fetch(`${base}/health`, { headers: { 'Accept': 'application/json' }, signal: timeoutSignal(15000) });
      const data = await parseJson(response);
      if (response.ok && data?.status === 'healthy') {
        markReady(base, data);
        const limits = data.downloadLimits || {};
        const limitText = Number.isFinite(Number(limits.maxFileMB)) && Number.isFinite(Number(limits.maxDurationMinutes))
          ? ` · maks ${Math.round(Number(limits.maxFileMB))} MB / ${Math.round(Number(limits.maxDurationMinutes))} menit` : '';
        return `${label}: aktif · versi ${data.version || 'tidak diketahui'}${data.role ? ` · peran ${data.role}` : ''}${limitText}`;
      }
      return `${label}: merespons tetapi tidak sehat (HTTP ${response.status}).`;
    } catch {
      return `${label}: belum merespons. Render Free mungkin sedang bangun atau koneksi sedang gagal.`;
    }
  }
  async function refreshApiHealth() {
    ui.apiHealth.textContent = 'Memeriksa 4 server Petik...';
    const lines = await Promise.all([
      ...API_SOCIAL_LIST.map((url, idx) => checkOneApi(`Server sosmed #${idx + 1}`, apiBase(url))),
      ...API_YT_LIST.map((url, idx) => checkOneApi(`Server YouTube #${idx + 1}`, apiBase(url)))
    ]);
    ui.apiHealth.textContent = lines.join('\n');
    if (state.lastApiUsed) ui.apiHealth.textContent += `\nAPI terakhir berhasil: ${state.lastApiUsed}`;
  }
  $('settings-open').addEventListener('click', () => {
    ui.customApi.value = safeStorageGet(STORAGE.api);
    showDialog(ui.settingsDialog);
    refreshApiHealth();
  });
  ui.settingsSave.addEventListener('click', () => {
    const value = ui.customApi.value.trim();
    if (value && !apiBase(value)) { ui.apiHealth.textContent = 'Alamat API harus berupa URL http atau https yang valid.'; return; }
    if (value) safeStorageSet(STORAGE.api, apiBase(value)); else { try { localStorage.removeItem(STORAGE.api); } catch { /* no-op */ } }
    ui.apiHealth.textContent = value ? 'API khusus disimpan. Akan dicoba sebelum API Petik.' : 'API khusus dikosongkan. API Petik akan dicoba pertama.';
    ui.settingsDialog.close();
  });
  $('history-open').addEventListener('click', () => { renderHistory(); showDialog(ui.historyDialog); });
  ui.historyList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-history-index]'); if (!button) return;
    const item = state.history[Number(button.dataset.historyIndex)]; if (!item) return;
    ui.url.value = item.url; updateDetection(); ui.historyDialog.close(); takeLink(item.url);
  });
  ui.clearHistory.addEventListener('click', () => { state.history = []; try { localStorage.removeItem(STORAGE.history); } catch { /* no-op */ } renderHistory(); });
  document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => $(button.dataset.close)?.close()));
  ui.settingsDialog.addEventListener('close', () => { ui.apiHealth.textContent = 'Urutan: API pilihan → API Petik (#1 → #2) → Cobalt.'; });

  renderPlatforms(); renderHistory(); updateDetection();
  ui.cancelDownload.hidden = true;
  ui.retryDownload.hidden = true;
  // Surface the current backend URLs in settings without probing them on every page load.
  ui.apiHealth.textContent = `Server sosmed: ${API_SOCIAL_LIST.join(', ')}\nServer YouTube: ${API_YT_LIST.join(', ')}`;
  // Bangunkan server Render di latar belakang selagi pengguna menempel tautan.
  warmUp('social');
})();

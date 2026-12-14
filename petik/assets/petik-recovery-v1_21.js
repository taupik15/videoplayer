/* Petik v1.21: pemulihan server YouTube dari web.
 * - Manual : tombol "Restart server YouTube" muncul saat YouTube menolak (bot-check/429) dan di Pengaturan.
 * - Otomatis: restart sekali (maks. 1x/10 menit per perangkat), tunggu server siap, lalu Ambil diulang.
 * - Manual lewat dashboard Render tetap bisa (Manual Deploy > Restart).
 * Server menolak restart yang tidak perlu (lihat /api/youtube/restart di API v1.21.0).
 */
(() => {
  'use strict';
  const YT_BASES = [
    'https://petik-universal-api-i3u5.onrender.com',
    'https://petik-universal-api-wnjn.onrender.com'
  ]; // harus sama dengan API_YT_LIST di petik-app
  const normBase = (u) => String(u || '').trim().replace(/\/+$/, '');
  const isKnownYtBase = (u) => YT_BASES.includes(normBase(u));
  const KEY_MODE = 'petik.ytRecovery';
  const KEY_TOKEN = 'petik.ytRestartToken';
  const KEY_AUTO_AT = 'petik.ytAutoRestartAt';
  const AUTO_COOLDOWN_MS = 10 * 60 * 1000;
  const WAIT_FIRST_MS = 8000;
  const WAIT_POLL_MS = 4000;
  const WAIT_MAX_MS = 150000;

  const store = {
    get(key, fallback = '') { try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch (_) { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch (_) { /* no-op */ } },
    del(key) { try { localStorage.removeItem(key); } catch (_) { /* no-op */ } }
  };
  let memToken = '';
  const tokenStore = {
    get() {
      // Hapus sisa token admin lama di localStorage agar tidak menetap lintas sesi/repo pada origin yang sama.
      store.del(KEY_TOKEN);
      try {
        const v = sessionStorage.getItem(KEY_TOKEN);
        if (v !== null) return v;
      } catch (_) {}
      return memToken;
    },
    set(value) {
      store.del(KEY_TOKEN);
      memToken = value;
      try { sessionStorage.setItem(KEY_TOKEN, value); } catch (_) { /* no-op */ }
    },
    del() {
      store.del(KEY_TOKEN);
      memToken = '';
      try { sessionStorage.removeItem(KEY_TOKEN); } catch (_) { /* no-op */ }
    }
  };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const $ = (id) => document.getElementById(id);
  const timeout = (ms) => (AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);

  let running = false;
  let lastUrl = '';
  let lastYtBase = YT_BASES[0];
  let box = null;

  function getMode() { return store.get(KEY_MODE, 'auto') === 'manual' ? 'manual' : 'auto'; }
  function getToken() { return tokenStore.get().trim(); }

  function ensureStyles() {
    if ($('petik-recovery-style')) return;
    const style = document.createElement('style');
    style.id = 'petik-recovery-style';
    style.textContent = [
      '.petik-recover{margin:12px 0;padding:14px 16px;border-radius:18px;border:1px solid #e6cbb8;background:#fdf3ee;color:#5b4636;font:500 14px/1.5 Outfit,system-ui,sans-serif}',
      '.petik-recover[hidden]{display:none}',
      '.petik-recover button{margin-top:10px;margin-right:8px;padding:10px 16px;border:0;border-radius:999px;background:#b8683a;color:#fff;font:600 14px Outfit,system-ui,sans-serif}',
      '.petik-recover button.alt{background:#f3e6dc;color:#8a4e2a}',
      '.petik-recover button[disabled]{opacity:.55}',
      '.petik-recovery-settings{margin:14px 0;padding-top:12px;border-top:1px solid #eadfd5}',
      '.petik-recovery-settings label{display:block;font-weight:600;margin:8px 0 4px}',
      '.petik-recovery-settings select,.petik-recovery-settings input{width:100%;box-sizing:border-box}',
      '.petik-recovery-note{margin-top:8px;font-size:13px;line-height:1.45;color:#7a6657;white-space:pre-wrap}'
    ].join('');
    document.head.appendChild(style);
  }

  function ensureBox() {
    if (box && box.isConnected) return box;
    const anchor = $('status-area');
    if (!anchor || !anchor.parentNode) return null;
    box = document.createElement('div');
    box.id = 'petik-recover-box';
    box.className = 'petik-recover';
    box.hidden = true;
    box.setAttribute('aria-live', 'polite');
    anchor.parentNode.insertBefore(box, anchor.nextSibling);
    return box;
  }

  function say(text, buttons = []) {
    const note = $('petik-recovery-note');
    if (note) note.textContent = text || '';
    const el = ensureBox();
    if (!el) return;
    el.textContent = '';
    if (!text) { el.hidden = true; return; }
    const p = document.createElement('div');
    p.textContent = text;
    el.appendChild(p);
    for (const item of buttons) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = item.label;
      if (item.alt) b.className = 'alt';
      b.addEventListener('click', item.onClick);
      el.appendChild(b);
    }
    el.hidden = false;
  }

  function errorMessage(data, status) {
    const raw = String(data?.error?.context?.message || data?.detail || `Server menjawab HTTP ${status}.`).replace(/\s+/g, ' ').trim();
    if (raw.length <= 280) return raw;
    return raw.slice(0, 279).replace(/\s+\S*$/, '').trim() + '…';
  }

  async function waitForNewBoot(base, oldBoot) {
    await sleep(WAIT_FIRST_MS);
    const until = Date.now() + WAIT_MAX_MS;
    while (Date.now() < until) {
      try {
        const response = await fetch(`${base}/health`, { cache: 'no-store', headers: { Accept: 'application/json' }, signal: timeout(7000) });
        if (response.ok) {
          const data = await response.json().catch(() => null);
          if (data && data.status === 'healthy' && (!oldBoot || !data.bootId || data.bootId !== oldBoot)) return true;
        }
      } catch (_) { /* server masih mati/bangun */ }
      await sleep(WAIT_POLL_MS);
    }
    return false;
  }

  async function recover(base, { auto = false } = {}) {
    if (running) return false;
    running = true;
    try {
      say('Meminta server YouTube restart...');
      const headers = { Accept: 'application/json' };
      const token = getToken();
      if (token) headers['X-Petik-Restart-Token'] = token;
      let response;
      try {
        response = await fetch(`${base}/api/youtube/restart`, { method: 'POST', headers, signal: timeout(100000) });
      } catch (_) {
        say('Server YouTube belum merespons (mungkin sedang bangun). Tunggu sekitar 1 menit, lalu coba lagi.', [{ label: 'Coba restart lagi', onClick: () => recover(base, { auto: false }) }]);
        return false;
      }
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || data.status !== 'restarting') {
        const code = data?.error?.code || '';
        const msg = errorMessage(data, response.status);
        if (auto && (response.status === 403 || response.status === 503 || /token administrasi|restart.*dinonaktifkan/i.test(msg))) {
          say('');
          return false;
        }
        let extra = '';
        if (code === 'restart.not_needed') extra = '\nUntuk restart manual, isi "Kode akses admin" di Pengaturan.';
        say(msg + extra);
        return false;
      }
      say('Server YouTube sedang restart dan mengambil koneksi baru. Biasanya 1–2 menit. Jangan tutup halaman ini...');
      const ok = await waitForNewBoot(base, data.bootId);
      if (!ok) {
        say('Server belum siap setelah menunggu. Tunggu sebentar lalu tekan Ambil lagi.', [{ label: 'Coba Ambil lagi', onClick: retryAmbil }]);
        return false;
      }
      say(auto ? 'Server YouTube sudah siap. Mengulang Ambil...' : 'Server YouTube sudah siap. Tekan Ambil lagi.', auto ? [] : [{ label: 'Ambil lagi', onClick: retryAmbil }]);
      return true;
    } finally {
      running = false;
    }
  }

  async function retryAmbil() {
    const input = $('source-url');
    const button = $('ambil-button');
    if (!input || !button) return false;
    if (lastUrl && input.value.trim() && input.value.trim() !== lastUrl.trim()) return false; // pengguna sudah ganti tautan
    for (let i = 0; i < 10 && button.disabled; i++) await sleep(500);
    if (button.disabled) return false;
    say('');
    button.click();
    return true;
  }

  function autoAllowed() {
    const at = Number(store.get(KEY_AUTO_AT, '0'));
    return !Number.isFinite(at) || Date.now() - at > AUTO_COOLDOWN_MS;
  }

  function onIssue(event) {
    const detail = event?.detail || {};
    const targetBase = normBase(detail.base);
    if (!isKnownYtBase(targetBase) || running) return;
    lastYtBase = targetBase;
    lastUrl = detail.url || ($('source-url')?.value || '');
    const hasToken = !!getToken();
    if (!hasToken) {
      say(
        'YouTube menolak sementara server Petik. Tekan Coba Ambil lagi untuk mencoba ulang/server cadangan (restart server hanya tersedia untuk pengelola dengan kode akses admin di Pengaturan).',
        [{ label: 'Coba Ambil lagi', onClick: retryAmbil }]
      );
      return;
    }
    const manualButton = [{ label: 'Restart server YouTube', onClick: () => recover(targetBase, { auto: false }) }];
    if (getMode() === 'auto' && autoAllowed()) {
      store.set(KEY_AUTO_AT, String(Date.now()));
      recover(targetBase, { auto: true }).then((ok) => { if (ok) retryAmbil(); });
      return;
    }
    const why = getMode() === 'auto'
      ? 'Restart otomatis sudah dipakai kurang dari 10 menit lalu, jadi kali ini manual.'
      : 'Mode pemulihan: manual.';
    say('YouTube menolak server Petik. ' + why + ' Restart server akan mengambil koneksi baru; butuh sekitar 1–2 menit.', manualButton);
  }

  function injectSettings() {
    const anchor = $('api-health');
    if (!anchor || $('petik-recovery-mode')) return;
    const wrap = document.createElement('div');
    wrap.className = 'petik-recovery-settings';
    wrap.innerHTML = [
      '<label for="petik-recovery-mode">Pemulihan server YouTube</label>',
      '<select id="petik-recovery-mode" class="settings-input"><option value="auto">Otomatis (restart sekali saat YouTube menolak)</option><option value="manual">Manual (tombol muncul saat gagal)</option></select>',
      '<label for="petik-recovery-token">Kode akses admin (opsional)</label>',
      '<input id="petik-recovery-token" class="settings-input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Token admin server (khusus pengelola)">',
      '<button id="petik-recovery-now" class="secondary-button" type="button" style="margin-top:10px">Restart server YouTube sekarang</button>',
      '<div id="petik-recovery-note" class="petik-recovery-note"></div>'
    ].join('');
    anchor.parentNode.insertBefore(wrap, anchor);
    const mode = $('petik-recovery-mode');
    const token = $('petik-recovery-token');
    mode.value = getMode();
    token.value = getToken();
    mode.addEventListener('change', () => store.set(KEY_MODE, mode.value));
    token.addEventListener('change', () => { const v = token.value.trim(); if (v) tokenStore.set(v); else tokenStore.del(); });
    $('petik-recovery-now').addEventListener('click', () => { token.dispatchEvent(new Event('change')); recover(lastYtBase, { auto: false }); });
    $('settings-open')?.addEventListener('click', () => { mode.value = getMode(); token.value = getToken(); });
  }

  function init() {
    store.del(KEY_TOKEN);
    ensureStyles();
    injectSettings();
    ensureBox();
    window.addEventListener('petik:youtube-issue', onIssue);
    // Pemeriksaan baru: sembunyikan pesan lama (kecuali restart sedang berjalan).
    document.addEventListener('submit', () => { if (!running) say(''); }, true);
  }

  window.PetikRecovery = Object.freeze({ version: '1.21.4', ytBases: YT_BASES.slice(), recover, retryAmbil, getMode, autoAllowed, _onIssue: onIssue });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();

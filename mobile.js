/* VideoPlayer v10.15.0 — Fase D: ketahanan mobile.
   Modul ini hanya berisi logika pembungkus (Wake Lock, estimasi waktu, notifikasi selesai,
   Media Session, status storage). Tidak menyentuh DSP, worker, exporter, atau jalur proses.
   Semua API browser diterima lewat parameter agar bisa diuji dengan mock. */
(function (root) {
  "use strict";

  function _vpDiag(scope, err) {
    try {
      var d = typeof self !== "undefined" && self.__vpDiag;
      if (d && typeof d.record === "function") d.record(scope, err);
    } catch (_) {}
  }

  function median(a) {
    var s = a.slice().sort(function (x, y) { return x - y; });
    var n = s.length;
    if (!n) return null;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }

  /* ---------- 1. Wake Lock ---------- */
  function createWakeLock(env) {
    var nav = env.nav, doc = env.doc;
    var supported = !!(nav && nav.wakeLock && typeof nav.wakeLock.request === "function");
    var sentinel = null, requesting = false, wanted = false, state = supported ? "idle" : "unsupported";
    var wasActive = false, failed = false;

    async function acquire() {
      if (!supported || sentinel || requesting || !wanted) return;
      if (doc && doc.hidden) return; /* request saat tab tersembunyi pasti ditolak; tunggu visibilitychange */
      requesting = true;
      try {
        var s = await nav.wakeLock.request("screen");
        if (!wanted) {
          /* Aktivitas sudah berhenti saat request masih berjalan: segera lepaskan agar tidak bocor. */
          if (s && typeof s.release === "function") { try { await s.release(); } catch (e0) {} }
          state = "idle";
          requesting = false;
          return;
        }
        sentinel = s;
        failed = false;
        state = "held";
        if (s && typeof s.addEventListener === "function") {
          s.addEventListener("release", function () {
            if (sentinel === s) sentinel = null;
            if (state === "held") state = "released";
          });
        }
      } catch (e) {
        failed = true;
        state = wanted ? "denied" : "idle";
      }
      requesting = false;
    }

    async function release() {
      wanted = false;
      var s = sentinel;
      sentinel = null;
      if (s && typeof s.release === "function") { try { await s.release(); } catch (e) {} }
      if (supported) state = "idle";
    }

    return {
      get supported() { return supported; },
      get state() { return state; },
      /* Dipanggil berkala dengan status aktivitas. Tidak pernah melempar galat dan tidak menghalangi proses. */
      sync: async function (active) {
        if (!supported) return;
        wanted = !!active;
        if (active) {
          /* Gagal sekali: jangan coba terus tiap detik; coba lagi saat aktivitas baru atau tab kembali aktif. */
          if (!wasActive) failed = false;
          if (!failed) await acquire();
        } else if (sentinel || requesting || state !== "idle") {
          await release();
        }
        wasActive = !!active;
      },
      onVisible: async function (active) {
        wanted = !!active;
        if (active && !sentinel) { failed = false; await acquire(); }
      },
      note: function () {
        if (state === "unsupported") return "Layar bisa mati sendiri saat proses panjang: browser ini belum mendukung penahan layar (iOS 16.4 ke atas). Jangan kunci layar dan biarkan tab terbuka.";
        if (state === "held") return "Layar ditahan tetap menyala selama proses berjalan.";
        if (state === "released") return "Penahan layar dilepas oleh sistem (mis. tab tersembunyi atau baterai rendah). Akan dipasang lagi saat halaman aktif kembali.";
        if (state === "denied") return "Penahan layar ditolak browser. Proses tetap berjalan; jangan kunci layar sampai selesai.";
        return "Penahan layar aktif otomatis saat proses, batch, ekspor, atau pengambilan tautan berjalan.";
      }
    };
  }

  /* ---------- 2. Estimasi waktu dari median RTF run sebelumnya ---------- */
  function estimateTime(runLog, modelId, threads, audioSec) {
    if (!(audioSec > 0) || !runLog || !runLog.length) return null;
    var rtfs = [];
    runLog.forEach(function (r) {
      if (r && r.ok === "ok" && r.model === modelId && String(r.req) === String(threads) && r.audioSec > 0 && r.wallMs > 0) {
        rtfs.push(r.wallMs / 1000 / r.audioSec);
      }
    });
    if (!rtfs.length) return null;
    var rtf = median(rtfs);
    return { rtf: rtf, runs: rtfs.length, seconds: rtf * audioSec };
  }
  function estimateText(est, fmtDuration, wavBytesText) {
    if (!est) return "";
    return "Perkiraan waktu proses ±" + fmtDuration(est.seconds) + " (median RTF " + est.rtf.toFixed(2).replace(".", ",") + " dari "
      + est.runs + " proses sebelumnya pada model dan thread ini)" + (wavBytesText ? "; ukuran hasil WAV sekitar " + wavBytesText : "")
      + ". Hanya perkiraan; waktu nyata bergantung suhu dan beban perangkat.";
  }

  /* ---------- 3. Notifikasi selesai (default mati) ---------- */
  function createNotifier(env) {
    var doc = env.doc, nav = env.nav, storage = env.storage, key = env.key || "videoplayer-v10-notify";
    var NotificationCtor = env.Notification;
    var baseTitle = null;
    var enabled = false;
    try { enabled = !!(storage && JSON.parse(storage.getItem(key) || "{}").on); } catch (e) { _vpDiag("mobile.notify.read", e); }

    function persist() { try { storage && storage.setItem(key, JSON.stringify({ on: enabled })); } catch (e) { _vpDiag("mobile.notify.write", e); } }
    function notificationGranted() {
      return !!(NotificationCtor && NotificationCtor.permission === "granted");
    }
    return {
      get enabled() { return enabled; },
      set: async function (on) {
        enabled = !!on;
        persist();
        if (enabled && NotificationCtor && NotificationCtor.permission === "default" && typeof NotificationCtor.requestPermission === "function") {
          try { await NotificationCtor.requestPermission(); } catch (e) { _vpDiag("mobile.notify.perm", e); }
        }
      },
      /* Judul tab selalu diubah bila tab tersembunyi; getar, bunyi, dan Notification hanya bila diaktifkan. */
      complete: function (ok, label) {
        var text = ok ? "Selesai" : "Berhenti";
        if (doc && doc.hidden) {
          if (baseTitle == null) baseTitle = doc.title;
          doc.title = (ok ? "✓ " : "• ") + text + " — " + baseTitle;
        }
        if (!enabled) return;
        try { if (nav && typeof nav.vibrate === "function") nav.vibrate(ok ? [120, 60, 120] : 120); } catch (e) {}
        try { if (typeof env.beep === "function") env.beep(ok); } catch (e) {}
        try {
          if (ok && doc && doc.hidden && notificationGranted()) {
            new NotificationCtor("VideoPlayer", { body: label || "Proses selesai." });
          }
        } catch (e) {}
      },
      restoreTitle: function () {
        if (baseTitle != null && doc) { doc.title = baseTitle; baseTitle = null; }
      }
    };
  }

  /* ---------- 4. Media Session untuk pemutar hasil vokal ---------- */
  function setupMediaSession(nav, MediaMetadataCtor, audio, getTitle) {
    var ms = nav && nav.mediaSession;
    if (!ms) return false;
    function meta() {
      try {
        if (typeof MediaMetadataCtor === "function") {
          ms.metadata = new MediaMetadataCtor({ title: getTitle(), artist: "VideoPlayer · Vokal", album: "Hasil vokal" });
        }
      } catch (e) {}
    }
    function syncPos() {
      try {
        if (typeof ms.setPositionState === "function" && isFinite(audio.duration) && audio.duration > 0) {
          var pos = Math.max(0, Math.min(audio.duration, audio.currentTime || 0));
          var rate = isFinite(audio.playbackRate) && audio.playbackRate > 0 ? audio.playbackRate : 1;
          ms.setPositionState({ duration: audio.duration, playbackRate: rate, position: pos });
        }
      } catch (e) {}
    }
    function setState(st) { try { ms.playbackState = st; } catch (e) {} }
    function handler(name, fn) { try { ms.setActionHandler(name, fn); } catch (e) {} }
    function seekBy(d) {
      var t = (audio.currentTime || 0) + d;
      if (isFinite(audio.duration)) t = Math.min(audio.duration, t);
      audio.currentTime = Math.max(0, t);
      syncPos();
    }
    handler("play", function () { var p = audio.play(); if (p && p.catch) p.catch(function () {}); });
    handler("pause", function () { audio.pause(); });
    handler("seekbackward", function (d) { seekBy(-((d && d.seekOffset) || 10)); });
    handler("seekforward", function (d) { seekBy((d && d.seekOffset) || 10); });
    handler("seekto", function (d) {
      if (d && isFinite(d.seekTime)) {
        var t = Math.max(0, d.seekTime);
        if (isFinite(audio.duration)) t = Math.min(audio.duration, t);
        audio.currentTime = t;
        syncPos();
      }
    });
    audio.addEventListener("play", function () { meta(); setState("playing"); syncPos(); });
    audio.addEventListener("pause", function () { setState("paused"); syncPos(); });
    audio.addEventListener("ended", function () { setState("none"); });
    audio.addEventListener("loadedmetadata", function () { meta(); syncPos(); });
    audio.addEventListener("ratechange", syncPos);
    return true;
  }

  /* ---------- 5. Status penyimpanan dalam bahasa mudah dibaca ---------- */
  async function storageStatus(nav, fmtBytes) {
    var st = nav && nav.storage, lines = [];
    var persisted = null;
    try { if (st && typeof st.persisted === "function") persisted = await st.persisted(); } catch (e) {}
    if (persisted === true) lines.push("Penyimpanan persisten: aktif (browser tidak akan menghapus data otomatis saat ruang menipis).");
    else if (persisted === false) lines.push("Penyimpanan persisten: belum diberikan. Browser bisa menghapus data sementara bila ruang perangkat menipis; ekspor hasil setelah selesai.");
    else lines.push("Penyimpanan persisten: tidak dapat diperiksa di browser ini.");
    try {
      if (st && typeof st.estimate === "function") {
        var e = await st.estimate();
        if (e && isFinite(e.quota) && isFinite(e.usage) && e.quota > 0) {
          var free = Math.max(0, e.quota - e.usage), pct = Math.round(e.usage / e.quota * 100);
          lines.push("Penyimpanan: terpakai " + fmtBytes(e.usage) + " dari kuota " + fmtBytes(e.quota) + " (" + pct + "%), sisa sekitar " + fmtBytes(free) + ".");
        }
      }
    } catch (e) {}
    return lines.join("\n");
  }

  var api = {
    median: median, createWakeLock: createWakeLock, estimateTime: estimateTime, estimateText: estimateText,
    createNotifier: createNotifier, setupMediaSession: setupMediaSession, storageStatus: storageStatus
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.VPMobile = api;
})(typeof self !== "undefined" ? self : this);

/* VideoPlayer v12.0.4 — OPFS Temporary Video Storage Helpers (Fase 6 modularized).
 * Encapsulates Origin Private File System (OPFS) temporary sink creation and
 * cleanup for zero-disk-pressure Petik video downloads, with Safari fallback. */
(function (root) {
  "use strict";

  var TMP_DIR = "videoplayer-tmp";

  function _diag(scope, err) {
    try {
      var d = root && root.__vpDiag;
      if (d && typeof d.record === "function") d.record(scope, err);
    } catch (_) {}
  }

  async function createTemporaryVideoSink(filename) {
    if (typeof navigator === "undefined" || !navigator.storage || typeof navigator.storage.getDirectory !== "function") return null;
    var rootDir = await navigator.storage.getDirectory();
    if (!rootDir || typeof rootDir.getDirectoryHandle !== "function") return null;
    var dir = await rootDir.getDirectoryHandle(TMP_DIR, { create: true });
    var ext = ((String(filename || "video.mp4").match(/\.([a-z0-9]{2,5})$/i) || [])[1] || "mp4").toLowerCase();
    var name = "source-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10) + "." + ext;
    var handle = await dir.getFileHandle(name, { create: true });
    /* Older Safari versions expose OPFS directory handles but not writable file streams. */
    if (!handle || typeof handle.createWritable !== "function") {
      try { await dir.removeEntry(name); } catch (e) { _diag("petik.opfs.remove", e); }
      return null;
    }
    var writable = await handle.createWritable({ keepExistingData: false });
    return { directory: TMP_DIR, name: name, handle: handle, writable: writable };
  }

  async function removeTemporaryFile(temp) {
    if (!temp || temp.directory !== TMP_DIR || !temp.name) return false;
    try {
      if (typeof navigator === "undefined" || !navigator.storage || typeof navigator.storage.getDirectory !== "function") return false;
      var rootDir = await navigator.storage.getDirectory();
      var dir = await rootDir.getDirectoryHandle(TMP_DIR, { create: false });
      await dir.removeEntry(temp.name);
      return true;
    } catch (e) {
      _diag("petik.opfs.removeFile", e);
      return false;
    }
  }

  async function cleanupOrphanTempFiles() {
    try {
      if (typeof navigator === "undefined" || !navigator.storage || typeof navigator.storage.getDirectory !== "function") return 0;
      var rootDir = await navigator.storage.getDirectory();
      if (!rootDir || typeof rootDir.removeEntry !== "function") return 0;
      await rootDir.removeEntry(TMP_DIR, { recursive: true });
      return 1;
    } catch (e) {
      _diag("petik.opfs.cleanup", e);
      return 0;
    }
  }

  var api = {
    TMP_DIR: TMP_DIR,
    createTemporaryVideoSink: createTemporaryVideoSink,
    removeTemporaryFile: removeTemporaryFile,
    cleanupOrphanTempFiles: cleanupOrphanTempFiles
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else if (root) {
    root.VPPetikOPFS = api;
  }
})(typeof self !== "undefined" ? self : this);

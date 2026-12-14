/* VideoPlayer v12.0.4 — Bounded Diagnostic Ring-Buffer (Fase 6 modularized).
 * Provides lightweight, privacy-safe error observability (window.__vpDiag /
 * window.VPDiag) without console spam or leaking URLs, tokens, or auth headers. */
(function (root) {
  "use strict";

  var DEFAULT_DIAG_LIMIT = 50;

  function sanitizeDiagMessage(errOrMsg) {
    var raw = "";
    if (errOrMsg && typeof errOrMsg === "object") {
      raw = (errOrMsg.name ? errOrMsg.name + ": " : "") + (errOrMsg.message || String(errOrMsg));
    } else if (errOrMsg != null) {
      raw = String(errOrMsg);
    }
    raw = raw
      .replace(/https?:\/\/[^\s"'<>]+/gi, "[url]")
      .replace(/(?:authorization[:=]\s*(?:bearer\s+)?|bearer\s+|token=|key=|auth=)[^\s&,;"']+/gi, "[redacted]")
      .replace(/\s+/g, " ")
      .trim();
    if (raw.length > 160) raw = raw.slice(0, 157) + "...";
    return raw || "error";
  }

  function createDiagBuffer(limit) {
    var maxEntries = typeof limit === "number" && limit > 0 ? Math.floor(limit) : DEFAULT_DIAG_LIMIT;
    var entries = [];

    function record(scope, errOrMsg) {
      var item = {
        ts: Date.now(),
        scope: String(scope || "app").slice(0, 48),
        msg: sanitizeDiagMessage(errOrMsg)
      };
      entries.push(item);
      if (entries.length > maxEntries) {
        entries.splice(0, entries.length - maxEntries);
      }
      return item;
    }

    function list() {
      return entries.slice();
    }

    function clear() {
      entries.length = 0;
    }

    function count() {
      return entries.length;
    }

    return {
      limit: maxEntries,
      record: record,
      list: list,
      clear: clear,
      count: count
    };
  }

  var shared = createDiagBuffer(DEFAULT_DIAG_LIMIT);

  var api = {
    DEFAULT_DIAG_LIMIT: DEFAULT_DIAG_LIMIT,
    createDiagBuffer: createDiagBuffer,
    sanitizeDiagMessage: sanitizeDiagMessage,
    shared: shared
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else if (root) {
    root.VPDiag = api;
    root.__vpDiag = shared;
  }
})(typeof self !== "undefined" ? self : this);

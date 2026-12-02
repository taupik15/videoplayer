(function (root) {
  "use strict";
  var config = root.VIDEO_EXPORT_CONFIG || {};
  function base() {
    var value = String(config.apiBase || "").trim().replace(/\/+$/, "");
    if (!value) return "";
    try {
      var parsed = new URL(value);
      if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") return "";
      return parsed.origin;
    } catch (e) { return ""; }
  }
  function isConfigured() { return !!base(); }
  async function request(path, options, token) {
    if (!base()) throw new Error("Backend unduhan video belum dikonfigurasi. Isi apiBase pada video-export-config.js setelah server dipasang.");
    options = options || {};
    var headers = Object.assign({}, options.headers || {});
    if (token) headers.Authorization = "Bearer " + token;
    if (options.body && !(options.body instanceof Blob) && typeof options.body !== "string") {
      headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(options.body);
    }
    var response = await fetch(base() + path, Object.assign({ method: "GET", mode: "cors", credentials: "omit", cache: "no-store" }, options, { headers: headers }));
    var data = null;
    try { data = await response.json(); } catch (e) {}
    if (!response.ok) throw new Error(data && data.error ? data.error : "Backend unduhan gagal (HTTP " + response.status + ").");
    return data;
  }
  var api = {
    isConfigured: isConfigured,
    createJob: async function (metadata) { return await request("/api/jobs", { method: "POST", body: metadata }); },
    uploadAudioPart: async function (id, token, index, samples, blob) {
      return await request("/api/jobs/" + encodeURIComponent(id) + "/audio/" + index, {
        method: "PUT", body: blob,
        headers: { "Content-Type": "application/octet-stream", "X-Part-Samples": String(samples) }
      }, token);
    },
    getJob: async function (id, token) { return await request("/api/jobs/" + encodeURIComponent(id), {}, token); },
    startJob: async function (id, token) { return await request("/api/jobs/" + encodeURIComponent(id) + "/start", { method: "POST", body: {} }, token); },
    cancelJob: async function (id, token) { return await request("/api/jobs/" + encodeURIComponent(id) + "/cancel", { method: "POST", body: {} }, token); },
    downloadUrl: function (id, token) {
      if (!base()) throw new Error("Backend unduhan video belum dikonfigurasi.");
      return base() + "/api/jobs/" + encodeURIComponent(id) + "/download?token=" + encodeURIComponent(token);
    }
  };
  root.VideoExportClient = Object.freeze(api);
})(typeof window !== "undefined" ? window : self);

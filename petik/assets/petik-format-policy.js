/* Petik v3.18.0 — Source-Aware Format, Resolution & Bitrate Policy.
 * Separates: (1) verifiable source formats/bitrates, (2) server FFmpeg capabilities,
 * and (3) valid output selections for single media & multi-item gallery/carousel.
 * Never guesses formats from titles, thumbnails, or proxied /api/preview URLs.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PetikFormatPolicy = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var AUDIO_FORMATS = ['mp3', 'm4a', 'wav', 'flac', 'ogg', 'opus', 'aac', 'webm'];
  var VIDEO_FORMATS = ['mp4', 'webm', 'mov', 'mkv', 'm4v'];
  var LOSSLESS_AUDIO = { wav: true, flac: true };
  var BITRATE_LADDER = [96, 128, 160, 192, 256, 320];

  var FORMAT_LABELS = {
    original: 'Format asli',
    mp3: 'MP3',
    m4a: 'M4A',
    wav: 'WAV',
    flac: 'FLAC',
    ogg: 'OGG',
    opus: 'Opus',
    aac: 'AAC',
    mp4: 'MP4',
    webm: 'WebM',
    mov: 'MOV',
    mkv: 'MKV',
    m4v: 'M4V'
  };

  var MIME_TO_EXT = {
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/m4a': 'm4a',
    'audio/aac': 'aac',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/wave': 'wav',
    'audio/flac': 'flac',
    'audio/x-flac': 'flac',
    'audio/ogg': 'ogg',
    'audio/opus': 'opus',
    'audio/webm': 'webm',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'video/x-matroska': 'mkv',
    'video/x-m4v': 'm4v'
  };

  function normExt(raw) {
    var s = String(raw || '').trim().toLowerCase().replace(/^\./, '');
    if (!s) return '';
    if (s === 'mpeg') return 'mp3';
    if (s === 'weba') return 'webm';
    if (s === 'qt') return 'mov';
    if (s === 'matroska') return 'mkv';
    return s;
  }

  function extFromMime(mime) {
    var base = String(mime || '').split(';')[0].trim().toLowerCase();
    return MIME_TO_EXT[base] || '';
  }

  function isProxiedOrOpaqueUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return true;
    try {
      var u = new URL(rawUrl, 'https://example.invalid');
      var p = (u.pathname || '').toLowerCase();
      if (p.indexOf('/api/preview') >= 0 || p.indexOf('/api/file/') >= 0 || p.endsWith('/tunnel')) return true;
      return false;
    } catch (e) {
      return true;
    }
  }

  function extFromDirectUrl(rawUrl) {
    if (isProxiedOrOpaqueUrl(rawUrl)) return '';
    try {
      var u = new URL(rawUrl, 'https://example.invalid');
      var match = (u.pathname || '').match(/\.([a-z0-9]{2,5})$/i);
      return match ? normExt(match[1]) : '';
    } catch (e) {
      return '';
    }
  }

  function extFromFilename(name) {
    var s = String(name || '').trim();
    if (!s) return '';
    var match = s.match(/\.([a-z0-9]{2,5})$/i);
    return match ? normExt(match[1]) : '';
  }

  function parseBitrateKbps(raw) {
    if (raw == null || raw === '') return 0;
    if (typeof raw === 'number' && isFinite(raw) && raw > 0) {
      return raw > 10000 ? Math.round(raw / 1000) : Math.round(raw);
    }
    var s = String(raw).trim().toLowerCase();
    var m = s.match(/(\d+(?:\.\d+)?)\s*(kbps|kbit\/s|k)?\b/);
    if (!m) return 0;
    var n = parseFloat(m[1]);
    if (!isFinite(n) || n <= 0) return 0;
    if (!m[2] && n > 10000) return Math.round(n / 1000);
    return Math.round(n);
  }

  function parseHeight(raw) {
    if (typeof raw === 'number' && isFinite(raw) && raw >= 144 && raw <= 4320) return Math.round(raw);
    var m = String(raw || '').match(/(4320|2160|1440|1080|720|480|360|240|144)\s*p?\b/i);
    return m ? Number(m[1]) : 0;
  }

  function addIfAllowed(set, ext, allowedList) {
    var clean = normExt(ext);
    if (clean && allowedList.indexOf(clean) >= 0) set[clean] = true;
  }

  function collectFromRecord(rec, mode, fmtSet, bitrates, heights) {
    if (!rec || typeof rec !== 'object') return;
    var allowed = mode === 'audio' ? AUDIO_FORMATS : VIDEO_FORMATS;
    var mimeExt = extFromMime(rec.mime || rec.mimeType || rec.contentType);
    if (mimeExt) addIfAllowed(fmtSet, mimeExt, allowed);
    addIfAllowed(fmtSet, rec.ext, allowed);
    addIfAllowed(fmtSet, rec.container, allowed);
    addIfAllowed(fmtSet, rec.format, allowed);
    var fnExt = extFromFilename(rec.filename || rec.fileName);
    if (fnExt) addIfAllowed(fmtSet, fnExt, allowed);
    var urlExt = extFromDirectUrl(rec.url || rec.directUrl);
    if (urlExt) addIfAllowed(fmtSet, urlExt, allowed);

    if (mode === 'audio') {
      var br = parseBitrateKbps(rec.audioBitrateKbps != null ? rec.audioBitrateKbps : (rec.abr != null ? rec.abr : (rec.bitrate != null ? rec.bitrate : rec.tbr)));
      if (br >= 32 && br <= 10000) bitrates.push(br);
    } else {
      var h = parseHeight(rec.height || rec.maxHeight || rec.resolution || rec.id);
      if (h > 0) heights.push(h);
    }
  }

  function extractSourceCapabilities(media, mode) {
    mode = mode === 'audio' ? 'audio' : 'video';
    var fmtSet = Object.create(null);
    var bitrates = [];
    var heights = [];
    var allowed = mode === 'audio' ? AUDIO_FORMATS : VIDEO_FORMATS;

    if (!media || typeof media !== 'object') {
      return { sourceFormats: [], sourceMaxBitrateKbps: null, sourceHeights: [], isLosslessOnly: false, hasMetadata: false };
    }

    if (media.kind === 'piped' && media.streams) {
      var list = mode === 'audio' ? (media.streams.audios || []) : (media.streams.videos || []);
      for (var pi = 0; pi < list.length; pi++) collectFromRecord(list[pi], mode, fmtSet, bitrates, heights);
    }

    var data = media.data || {};
    var explicitList = mode === 'audio'
      ? (data.sourceAudioFormats || data.audioFormats || data.sourceFormats)
      : (data.sourceVideoFormats || data.videoFormats || data.sourceFormats);
    if (Array.isArray(explicitList)) {
      for (var ei = 0; ei < explicitList.length; ei++) addIfAllowed(fmtSet, explicitList[ei], allowed);
    }

    if (data.sourceAudioBitrateKbps || data.audioBitrateKbps || data.maxAudioBitrateKbps) {
      var topBr = parseBitrateKbps(data.sourceAudioBitrateKbps || data.audioBitrateKbps || data.maxAudioBitrateKbps);
      if (topBr >= 32 && mode === 'audio') bitrates.push(topBr);
    }

    collectFromRecord({
      mime: data.mime || data.mimeType || data.contentType,
      ext: data.ext || data.container,
      filename: data.filename,
      bitrate: mode === 'audio' ? (data.abr || data.bitrate) : null,
      height: mode === 'video' ? (data.height || data.maxHeight) : null
    }, mode, fmtSet, bitrates, heights);

    if (Array.isArray(data.formats)) {
      for (var fi = 0; fi < data.formats.length; fi++) {
        var f = data.formats[fi];
        if (!f || typeof f !== 'object') continue;
        if (mode === 'audio' && f.acodec === 'none') continue;
        if (mode === 'video' && f.vcodec === 'none') continue;
        collectFromRecord(f, mode, fmtSet, bitrates, heights);
      }
    }

    if (data.directUrls && typeof data.directUrls === 'object') {
      var directKey = mode === 'audio' ? data.directUrls.audio : data.directUrls.video;
      var dExt = extFromDirectUrl(directKey);
      if (dExt) addIfAllowed(fmtSet, dExt, allowed);
    }
    if (mode === 'video' && data.previewDirectUrl) {
      var pExt = extFromDirectUrl(data.previewDirectUrl);
      if (pExt) addIfAllowed(fmtSet, pExt, allowed);
    }

    var optList = mode === 'audio' ? (data.audioOptions || []) : (data.videoOptions || []);
    if (Array.isArray(optList)) {
      for (var oi = 0; oi < optList.length; oi++) collectFromRecord(optList[oi], mode, fmtSet, bitrates, heights);
    }

    var items = Array.isArray(data.mediaItems) ? data.mediaItems : [];
    if (items.length === 1) {
      collectFromRecord(items[0], mode, fmtSet, bitrates, heights);
    }

    var sourceFormats = allowed.filter(function (f) { return !!fmtSet[f]; });
    var uniqueHeights = [];
    heights.sort(function (a, b) { return a - b; });
    for (var hi = 0; hi < heights.length; hi++) {
      if (uniqueHeights.indexOf(heights[hi]) < 0) uniqueHeights.push(heights[hi]);
    }
    var maxBr = bitrates.length ? Math.max.apply(null, bitrates) : null;
    var isLosslessOnly = mode === 'audio' && sourceFormats.length > 0 && sourceFormats.every(function (f) { return !!LOSSLESS_AUDIO[f]; });

    return {
      sourceFormats: sourceFormats,
      sourceMaxBitrateKbps: maxBr,
      sourceHeights: uniqueHeights,
      isLosslessOnly: isLosslessOnly,
      hasMetadata: sourceFormats.length > 0 || maxBr !== null || uniqueHeights.length > 0
    };
  }

  function normalizeServerList(arr) {
    if (!Array.isArray(arr) || !arr.length) return null;
    var set = Object.create(null);
    for (var i = 0; i < arr.length; i++) set[String(arr[i]).trim().toLowerCase()] = true;
    return set;
  }

  function formatLabel(id) {
    return FORMAT_LABELS[id] || String(id || '').toUpperCase();
  }

  function resolveAudioPolicy(media, serverCaps, savedFormat, savedBitrate) {
    var caps = serverCaps || {};
    var src = extractSourceCapabilities(media, 'audio');
    var canUseServer = Boolean(media && media.kind === 'native' && caps.ffmpegKnown && caps.ffmpegAvailable);
    var srvFormats = normalizeServerList(caps.opts && caps.opts.audioFormats);
    var srvBitrates = normalizeServerList(caps.opts && caps.opts.audioBitrateKbps);

    var outputFormats = [];
    if (!canUseServer || !src.sourceFormats.length) {
      outputFormats = [{ id: 'original', label: src.sourceFormats.length === 1 ? (formatLabel(src.sourceFormats[0]) + ' (asli)') : 'Format asli' }];
    } else {
      for (var i = 0; i < src.sourceFormats.length; i++) {
        var f = src.sourceFormats[i];
        if (!srvFormats || srvFormats[f]) {
          outputFormats.push({ id: f, label: formatLabel(f) });
        }
      }
      if (!outputFormats.length) {
        outputFormats = [{ id: 'original', label: src.sourceFormats.length === 1 ? (formatLabel(src.sourceFormats[0]) + ' (asli)') : 'Format asli' }];
      }
    }

    var wantFmt = String(savedFormat || '').toLowerCase();
    var selectedFormat = outputFormats.some(function (o) { return o.id === wantFmt; })
      ? wantFmt
      : outputFormats[0].id;

    var isLosslessSelected = !!LOSSLESS_AUDIO[selectedFormat] || (selectedFormat === 'original' && src.isLosslessOnly);
    var showBitrate = false;
    var outputBitrates = [];

    if (isLosslessSelected) {
      showBitrate = false;
      outputBitrates = [{ id: 'best', label: 'Lossless (asli)' }];
    } else if (!canUseServer || selectedFormat === 'original' || !src.sourceMaxBitrateKbps) {
      showBitrate = true;
      outputBitrates = [{ id: 'best', label: 'Asli / terbaik yang tersedia' }];
    } else {
      showBitrate = true;
      for (var bi = 0; bi < BITRATE_LADDER.length; bi++) {
        var kbps = BITRATE_LADDER[bi];
        if (kbps > src.sourceMaxBitrateKbps) continue;
        if (srvBitrates && !srvBitrates[String(kbps)]) continue;
        outputBitrates.push({ id: String(kbps), label: kbps + ' kbps' });
      }
      if (!outputBitrates.length) {
        outputBitrates = [{ id: 'best', label: 'Asli / terbaik yang tersedia' }];
      }
    }

    var wantBr = String(savedBitrate || '').toLowerCase();
    var selectedBitrate = outputBitrates.some(function (o) { return o.id === wantBr; })
      ? wantBr
      : outputBitrates[outputBitrates.length - 1].id;

    var summaryLines = [];
    if (src.sourceFormats.length) {
      var fmtText = src.sourceFormats.map(formatLabel).join(', ');
      if (src.isLosslessOnly) summaryLines.push('Format sumber: ' + fmtText + ' (lossless)');
      else if (src.sourceMaxBitrateKbps) summaryLines.push('Format sumber: ' + fmtText + ' · Maksimal ' + src.sourceMaxBitrateKbps + ' kbps');
      else summaryLines.push('Format sumber: ' + fmtText);
    }
    summaryLines.push('Format tersedia: ' + outputFormats.map(function (o) { return o.label; }).join(', '));
    if (showBitrate && outputBitrates.length > 1) {
      summaryLines.push('Bitrate tersedia: ' + outputBitrates[0].id + '–' + outputBitrates[outputBitrates.length - 1].id + ' kbps');
    }

    var helpText = '';
    if (media && media.kind === 'piped') {
      helpText = 'Stream langsung dari Piped. Hanya format asli sumber yang tersedia tanpa konversi.';
    } else if (media && media.kind === 'legacy') {
      helpText = 'Stream langsung dari Cobalt. Hanya format asli sumber yang tersedia tanpa konversi.';
    } else if (!caps.ffmpegKnown) {
      helpText = 'Memeriksa kemampuan server… Sementara ini hanya Format asli yang ditampilkan agar aman.';
    } else if (!caps.ffmpegAvailable) {
      helpText = 'Server aktif tidak memiliki FFmpeg, sehingga hanya Format asli yang tersedia.';
    } else if (isLosslessSelected) {
      helpText = 'Sumber lossless (FLAC/WAV) tidak memakai batas bitrate lossy.';
    } else if (!src.sourceFormats.length) {
      helpText = 'Metadata format/bitrate sumber tidak dilaporkan extractor. Menggunakan Format asli dan kualitas terbaik yang tersedia tanpa mengarang opsi.';
    } else if (!src.sourceMaxBitrateKbps) {
      helpText = 'Bitrate maksimum sumber tidak tersedia dari metadata. Menggunakan kualitas asli/terbaik yang tersedia tanpa mengarang batas bitrate.';
    } else {
      helpText = 'Pilihan mengikuti format dan batas bitrate sumber serta kemampuan server. Bitrate lebih tinggi tidak menambah detail dari sumber.';
    }

    return {
      source: src,
      outputFormats: outputFormats,
      outputBitrates: outputBitrates,
      showBitrate: showBitrate,
      selectedFormat: selectedFormat,
      selectedBitrate: selectedBitrate,
      summaryLines: summaryLines,
      helpText: helpText
    };
  }

  function resolveVideoPolicy(media, serverCaps, savedFormat, savedQuality) {
    var caps = serverCaps || {};
    var src = extractSourceCapabilities(media, 'video');
    var canUseServer = Boolean(media && media.kind === 'native' && caps.ffmpegKnown && caps.ffmpegAvailable);
    var srvFormats = normalizeServerList(caps.opts && caps.opts.videoFormats);

    var outputFormats = [];
    if (!canUseServer || !src.sourceFormats.length) {
      outputFormats = [{ id: 'original', label: src.sourceFormats.length === 1 ? (formatLabel(src.sourceFormats[0]) + ' (asli)') : 'Format asli' }];
    } else {
      for (var i = 0; i < src.sourceFormats.length; i++) {
        var f = src.sourceFormats[i];
        if (!srvFormats || srvFormats[f]) {
          outputFormats.push({ id: f, label: formatLabel(f) });
        } else {
          outputFormats.push({ id: 'original', label: formatLabel(f) + ' (asli)' });
        }
      }
      var seen = Object.create(null);
      outputFormats = outputFormats.filter(function (o) {
        if (seen[o.id]) return false;
        seen[o.id] = true;
        return true;
      });
      if (!outputFormats.length) outputFormats = [{ id: 'original', label: 'Format asli' }];
    }

    var wantFmt = String(savedFormat || '').toLowerCase();
    var selectedFormat = outputFormats.some(function (o) { return o.id === wantFmt; })
      ? wantFmt
      : outputFormats[0].id;

    var outputQualities = [];
    if (src.sourceHeights.length) {
      for (var hi = 0; hi < src.sourceHeights.length; hi++) {
        var h = src.sourceHeights[hi];
        outputQualities.push({ id: String(h), label: h + 'p' });
      }
      outputQualities.push({ id: 'max', label: 'Terbaik yang tersedia (' + src.sourceHeights[src.sourceHeights.length - 1] + 'p)' });
    } else {
      outputQualities.push({ id: 'max', label: 'Terbaik yang tersedia' });
    }

    var wantQ = String(savedQuality || 'max').toLowerCase();
    var selectedQuality = outputQualities.some(function (o) { return o.id === wantQ; })
      ? wantQ
      : 'max';

    var summaryLines = [];
    if (src.sourceFormats.length) {
      var line = 'Format sumber: ' + src.sourceFormats.map(formatLabel).join(', ');
      if (src.sourceHeights.length) line += ' · Maksimal ' + src.sourceHeights[src.sourceHeights.length - 1] + 'p';
      summaryLines.push(line);
    } else if (src.sourceHeights.length) {
      summaryLines.push('Resolusi sumber: ' + src.sourceHeights.map(function (h) { return h + 'p'; }).join(', '));
    }
    summaryLines.push('Format tersedia: ' + outputFormats.map(function (o) { return o.label; }).join(', '));

    var helpText = '';
    if (media && media.kind !== 'native') {
      helpText = 'Stream langsung dari sumber. Format dan resolusi tidak dikonversi oleh Petik.';
    } else if (!caps.ffmpegKnown) {
      helpText = 'Memeriksa kemampuan server… Sementara ini hanya Format asli yang ditampilkan.';
    } else if (!caps.ffmpegAvailable) {
      helpText = 'Server aktif tidak memiliki FFmpeg, sehingga hanya Format asli yang tersedia.';
    } else {
      helpText = 'Hanya format dan resolusi yang tersedia dari sumber yang ditampilkan (tanpa upscale).';
    }

    return {
      source: src,
      outputFormats: outputFormats,
      outputQualities: outputQualities,
      selectedFormat: selectedFormat,
      selectedQuality: selectedQuality,
      summaryLines: summaryLines,
      helpText: helpText
    };
  }

  function intersectLists(lists) {
    if (!lists.length) return [];
    var base = lists[0].slice();
    for (var i = 1; i < lists.length; i++) {
      var cur = lists[i];
      base = base.filter(function (v) { return cur.indexOf(v) >= 0; });
    }
    return base;
  }

  function resolveGalleryPolicy(selectedItems, mode, serverCaps, savedSettings) {
    var items = Array.isArray(selectedItems) ? selectedItems : [];
    var saved = savedSettings || {};
    var typeOf = function (it) { return it.type || (it.kind === 'video' ? 'video' : it.kind === 'audio' ? 'audio' : 'photo'); };
    var eligible = items.filter(function (it) {
      var t = typeOf(it);
      return mode === 'audio' ? (t === 'video' || t === 'audio') : (t === 'photo' || t === 'video');
    });

    if (mode === 'audio') {
      var perItemFmts = [];
      var knownBitrates = [];
      var allLossless = eligible.length > 0;
      for (var i = 0; i < eligible.length; i++) {
        var fakeMedia = { kind: 'native', data: { mediaItems: [eligible[i]] } };
        var cap = extractSourceCapabilities(fakeMedia, 'audio');
        if (cap.sourceFormats.length) perItemFmts.push(cap.sourceFormats);
        else perItemFmts.push([]);
        if (cap.sourceMaxBitrateKbps) knownBitrates.push(cap.sourceMaxBitrateKbps);
        if (!cap.isLosslessOnly) allLossless = false;
      }
      var commonFormats = perItemFmts.length ? intersectLists(perItemFmts) : [];
      var commonMaxBr = knownBitrates.length === eligible.length && knownBitrates.length > 0
        ? Math.min.apply(null, knownBitrates)
        : null;
      var syntheticMedia = {
        kind: 'native',
        data: {
          sourceAudioFormats: commonFormats,
          sourceAudioBitrateKbps: commonMaxBr
        }
      };
      var policy = resolveAudioPolicy(syntheticMedia, serverCaps, saved.audioFormat, saved.audioQuality);
      if (eligible.length > 1 && !commonFormats.length) {
        policy.helpText = 'Media terpilih memiliki format berbeda atau tidak terdeteksi. Menggunakan Format asli agar semua item kompatibel.';
      }
      return policy;
    }

    var videoItems = eligible.filter(function (it) { return typeOf(it) === 'video'; });
    var vFmts = [];
    var vHeights = [];
    for (var vi = 0; vi < videoItems.length; vi++) {
      var vFake = { kind: 'native', data: { mediaItems: [videoItems[vi]] } };
      var vCap = extractSourceCapabilities(vFake, 'video');
      vFmts.push(vCap.sourceFormats);
      if (vCap.sourceHeights.length) vHeights.push(vCap.sourceHeights[vCap.sourceHeights.length - 1]);
    }
    var commonVideoFormats = vFmts.length ? intersectLists(vFmts) : [];
    var maxCompatibleHeight = vHeights.length ? Math.max.apply(null, vHeights) : 0;
    var heightLadder = [360, 480, 720, 1080, 1440, 2160].filter(function (h) { return maxCompatibleHeight > 0 && h <= maxCompatibleHeight; });
    var syntheticVideo = {
      kind: 'native',
      data: {
        sourceVideoFormats: commonVideoFormats,
        videoOptions: heightLadder.map(function (h) { return { id: String(h), height: h }; })
      }
    };
    var vPolicy = resolveVideoPolicy(syntheticVideo, serverCaps, saved.videoFormat, saved.videoQuality);
    if (videoItems.length > 1 && !commonVideoFormats.length) {
      vPolicy.helpText = 'Video terpilih memiliki format berbeda atau tidak terdeteksi. Menggunakan Format asli agar semua video kompatibel.';
    }
    return vPolicy;
  }

  return {
    BITRATE_LADDER: BITRATE_LADDER,
    extractSourceCapabilities: extractSourceCapabilities,
    resolveAudioPolicy: resolveAudioPolicy,
    resolveVideoPolicy: resolveVideoPolicy,
    resolveGalleryPolicy: resolveGalleryPolicy
  };
});

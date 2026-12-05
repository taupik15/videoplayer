/* Minimal ZIP writer (store/no compression), browser + Node compatible. */
(function (root) {
  "use strict";

  function u16(v) { return Uint8Array.of(v & 255, (v >>> 8) & 255); }
  function u32(v) { return Uint8Array.of(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); }

  async function crc32(blob) {
    var table = crc32.table;
    if (!table) {
      table = crc32.table = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        table[n] = c >>> 0;
      }
    }
    var value = 0xffffffff, step = 1024 * 1024;
    for (var at = 0; at < blob.size; at += step) {
      var data = new Uint8Array(await blob.slice(at, Math.min(blob.size, at + step)).arrayBuffer());
      for (var i = 0; i < data.length; i++) value = table[(value ^ data[i]) & 255] ^ (value >>> 8);
    }
    return (value ^ 0xffffffff) >>> 0;
  }

  function sanitizeEntryName(raw, fallbackIdx) {
    var s = String(raw || ("file-" + fallbackIdx))
      .replace(/\\/g, "/")
      .replace(/[\x00-\x1f]/g, "")
      .split("/")
      .filter(function (seg) { return seg && seg !== "." && seg !== ".."; })
      .join("/");
    return s || ("file-" + fallbackIdx);
  }

  async function create(entries) {
    if (!Array.isArray(entries) || !entries.length) throw new Error("ZIP harus berisi minimal satu file.");
    if (entries.length >= 65535) throw new Error("Jumlah file melampaui batas ZIP klasik.");
    var local = [], central = [], offset = 0, centralSize = 0;
    var usedNames = Object.create(null);
    var now = new Date();
    var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
    var dosDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

    for (var i = 0; i < entries.length; i++) {
      var blob = entries[i] && entries[i].blob;
      if (!(blob instanceof Blob)) throw new Error("Entri ZIP ke-" + (i + 1) + " bukan Blob.");
      var cleanName = sanitizeEntryName(entries[i].name, i + 1);
      var key = cleanName.toLowerCase();
      if (usedNames[key]) {
        var slash = cleanName.lastIndexOf("/");
        var dot = cleanName.lastIndexOf(".");
        var hasExt = dot > slash + 1;
        var basePart = hasExt ? cleanName.slice(0, dot) : cleanName;
        var extPart = hasExt ? cleanName.slice(dot) : "";
        var dup = usedNames[key];
        var candidate = cleanName;
        do {
          dup++;
          candidate = basePart + "-" + dup + extPart;
        } while (usedNames[candidate.toLowerCase()]);
        usedNames[key] = dup;
        cleanName = candidate;
        usedNames[cleanName.toLowerCase()] = 1;
      } else {
        usedNames[key] = 1;
      }
      var name = new TextEncoder().encode(cleanName);
      if (!name.length || name.length >= 65535) throw new Error("Nama file ZIP tidak valid atau terlalu panjang.");
      if (blob.size >= 0xffffffff || offset >= 0xffffffff) throw new Error("ZIP klasik tidak mendukung file atau offset di atas 4 GB.");
      var checksum = await crc32(blob), size = blob.size;

      var localHeader = [
        Uint8Array.of(80, 75, 3, 4),
        u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate),
        u32(checksum), u32(size), u32(size), u16(name.length), u16(0), name, blob
      ];
      local.push.apply(local, localHeader);

      var centralHeader = [
        Uint8Array.of(80, 75, 1, 2),
        u16(20), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate),
        u32(checksum), u32(size), u32(size), u16(name.length), u16(0), u16(0),
        u16(0), u16(0), u32(0), u32(offset), name
      ];
      central.push.apply(central, centralHeader);
      offset += 30 + name.length + size;
      centralSize += 46 + name.length;
      if (offset >= 0xffffffff || centralSize >= 0xffffffff) throw new Error("Ukuran batch melewati batas ZIP klasik 4 GB.");
    }

    var end = [
      Uint8Array.of(80, 75, 5, 6), u16(0), u16(0), u16(entries.length),
      u16(entries.length), u32(centralSize), u32(offset), u16(0)
    ];
    return new Blob(local.concat(central, end), { type: "application/zip" });
  }

  var api = { create: create, crc32: crc32 };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ZipStore = api;
})(typeof self !== "undefined" ? self : this);

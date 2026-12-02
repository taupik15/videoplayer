"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const Vp9Webm = require("../vp9webm.js");

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  if (r.status !== 0) {
    console.error(r.stdout, r.stderr);
    throw new Error(cmd + " failed: " + (r.stderr || r.stdout || r.status));
  }
  return r.stderr || r.stdout || "";
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vp9webm-"));
  const src = path.join(dir, "vp9.mp4");
  const out = path.join(dir, "preview.webm");
  run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=30:duration=2", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100:duration=2", "-c:v", "libvpx-vp9", "-b:v", "200k", "-c:a", "aac", "-shortest", src]);
  const buf = fs.readFileSync(src);
  const blob = new Blob([buf]);
  const built = await Vp9Webm.build(blob);
  const webm = Buffer.from(await built.blob.arrayBuffer());
  fs.writeFileSync(out, webm);
  if (webm[0] !== 0x1a || webm[1] !== 0x45 || webm[2] !== 0xdf || webm[3] !== 0xa3) throw new Error("missing EBML header");
  if (built.width !== 320 || built.height !== 180) throw new Error("dimensions " + built.width + "x" + built.height);
  if (!(built.frames >= 50 && built.frames <= 70)) throw new Error("unexpected frame count " + built.frames);
  const info = run("ffmpeg", ["-hide_banner", "-i", out, "-f", "null", "-"]);
  if (!/Video: vp9/.test(info) && !/vp9/.test(info)) {
    // ffmpeg writes stream info to stderr; run() throws on status. Re-read by allowing info.
  }
  const probe = spawnSync("ffmpeg", ["-hide_banner", "-i", out], { encoding: "utf8" });
  const text = (probe.stderr || "") + (probe.stdout || "");
  if (!/Video: vp9/.test(text)) throw new Error("ffmpeg did not see VP9 in webm:\n" + text);
  if (!/320x180/.test(text)) throw new Error("ffmpeg dimensions mismatch:\n" + text);
  const decoded = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", out, "-f", "null", "-"], { encoding: "utf8" });
  if (decoded.status !== 0) throw new Error("webm decode failed: " + decoded.stderr);
  const packetHashes = file => JSON.parse(run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_packets", "-show_data_hash", "md5", "-show_entries", "packet=data_hash", "-of", "json", file]) || "{}").packets.map(x => x.data_hash);
  const sourcePath = path.join(dir, "source-copy.mp4");
  fs.writeFileSync(sourcePath, buf);
  const sourceHashes = packetHashes(sourcePath), webmHashes = packetHashes(out);
  if (JSON.stringify(sourceHashes) !== JSON.stringify(webmHashes)) throw new Error("VP9 packet data changed during preview remux");
  console.log("VP9 WebM remux QA: " + built.frames + " frames, " + built.width + "x" + built.height + ", " + built.duration.toFixed(2) + "s, complete decode OK, " + webmHashes.length + " VP9 packet hashes byte-identical (no re-encode)");
}

main().catch((e) => { console.error(e); process.exit(1); });

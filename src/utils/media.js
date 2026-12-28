import { createWriteStream } from "node:fs";
import { stat, rename, rm, utimes } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { TEMP } from "./cleanup.js";
import { ValidateUrl } from "./ValidateUrl.js";
import { AppError } from "../middleware/errorHandler.js";

const run = promisify(execFile);
const MAX_BYTES = Number(process.env.MAX_MB || 200) * 1024 * 1024;
// Local files only; playlist formats are blocked
const INPUT = ["-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm,ogg,mp3,wav,flac,avi"];

// Validate every redirect again
async function safeFetch(url, signal) {
  for (let i = 0; i < 5; i++) {
    const res = await fetch(url, {
      redirect: "manual", signal,
      headers: { "User-Agent": "VidTube/1.0 (educational project)" },
    });
    if (res.status < 300 || res.status >= 400) return res;
    url = validateUrl(new URL(res.headers.get("location"), url).href);
  }
  throw new AppError(502, "Too many redirects.");
}

export async function getSource(url) {
  const file = path.join(TEMP, createHash("sha256").update(url.href).digest("hex") + ".src");
  try {
    await stat(file);
    await utimes(file, new Date(), new Date());
    return file;
  } catch { /* not cached */ }

  const part = `${file}.${randomUUID()}.part`;
  try {
    const res = await safeFetch(url, AbortSignal.timeout(90_000));
    if (res.status === 401 || res.status === 403) throw new AppError(403, "This video is private.");
    if (res.status === 404 || res.status === 410) throw new AppError(404, "Video not found.");
    if (!res.ok) throw new AppError(502, "The source server returned an error.");
    if (!/^(video|audio)\/|^application\/(ogg|octet-stream)/.test(res.headers.get("content-type") || ""))
      throw new AppError(415, "This is not a direct video or audio file link.");

    let size = 0;
    const limit = new Transform({
      transform(chunk, enc, done) {
        size += chunk.length;
        done(size > MAX_BYTES ? new AppError(413, "The file is too large.") : null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body), limit, createWriteStream(part));
    await rename(part, file);
    return file;
  } catch (err) {
    await rm(part, { force: true });
    if (err instanceof AppError) throw err;
    throw new AppError(502, "Could not get the file from the source (network or timeout).");
  }
}

export async function probe(file) {
  try {
    const { stdout } = await run("ffprobe", ["-v", "error", ...INPUT,
      "-show_entries", "format=duration:stream=codec_type,height:stream_disposition=attached_pic",
      "-of", "json", file], { timeout: 30_000 });
    const data = JSON.parse(stdout);
    const video = data.streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
    return {
      duration: Number(data.format.duration),
      height: video?.height || 0,
      hasAudio: data.streams.some((s) => s.codec_type === "audio"),
    };
  } catch {
    throw new AppError(415, "The file could not be read.");
  }
}

export async function thumbnail(file, duration) {
  try {
    const { stdout } = await run("ffmpeg", ["-v", "error", "-ss", String((duration || 0) / 10), ...INPUT,
      "-i", file, "-frames:v", "1", "-vf", "scale=640:-2", "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"],
      { encoding: "buffer", timeout: 30_000, maxBuffer: 5 * 1024 * 1024 });
    return stdout.length ? "data:image/jpeg;base64," + stdout.toString("base64") : null;
  } catch { return null; }
}

export async function convert(file, format, height) {
  const out = path.join(TEMP, `${randomUUID()}.${format}`);
  const options = format === "mp3"
    ? ["-vn", "-c:a", "libmp3lame", "-q:a", "2"]
    : ["-map", "0:V:0", "-map", "0:a:0?", "-vf", `scale=-2:${height}`, "-c:v", "libx264",
       "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart"];
  try {
    await run("ffmpeg", ["-v", "error", ...INPUT, "-i", file, ...options, out], { timeout: 5 * 60_000 });
    return out;
  } catch (err) {
    await rm(out, { force: true });
    console.error(err.stderr || err.message);
    throw new AppError(500, "Conversion failed. Try a smaller file or lower quality.");
  }
}

import { Router } from "express";
import { rm } from "node:fs/promises";
import { ValidateUrl } from "../utils/ValidateUrl.js";
import { getSource, probe, thumbnail, convert } from "../utils/media.js";
import { AppError } from "../middleware/errorHandler.js";

const router = Router();
const QUALITIES = [360, 720, 1080];
const MAX_JOBS = 2;
let jobs = 0;

// Run at most MAX_JOBS at once so the server does not crash
async function withSlot(task) {
  if (jobs >= MAX_JOBS) throw new AppError(503, "Server is busy. Try again shortly.");
  jobs++;
  try { return await task(); } finally { jobs--; }
}

router.post("/info", async (req, res) => {
  const url = validateUrl(req.body?.url);
  res.json(await withSlot(async () => {
    const file = await getSource(url);
    const meta = await probe(file);
    let title = url.pathname.split("/").pop() || "video";
    try { title = decodeURIComponent(title); } catch {}
    return {
      title,
      duration: meta.duration,
      thumbnail: meta.height ? await thumbnail(file, meta.duration) : null,
      qualities: QUALITIES.filter((q) => meta.height >= q),
    };
  }));
});

router.get("/download", async (req, res) => {
  const url = validateUrl(req.query.url);
  const { format, quality } = req.query;
  const height = Number(quality);
  if (!["mp3", "mp4"].includes(format) || (format === "mp4" && !QUALITIES.includes(height)))
    throw new AppError(400, "Invalid format or quality.");

  const out = await withSlot(async () => {
    const file = await getSource(url);
    const meta = await probe(file);
    if (format === "mp3" && !meta.hasAudio) throw new AppError(422, "This video has no audio.");
    if (format === "mp4" && meta.height < height) throw new AppError(422, "This quality is not available.");
    return convert(file, format, height);
  });
  // Delete right after sending, even if sending fails
  res.download(out, `video.${format}`, (err) => {
    rm(out, { force: true }).catch(console.error);
    if (err && !res.headersSent) res.status(500).json({ error: "Could not send the file." });
  });
});

export default router;

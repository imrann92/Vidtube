import { Router } from "express";
"axios": "^1.7.0",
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

app.post('/api/fetch', async (req, res) => { // Apne existing route ka naam hi rehne dein
  const { url } = req.body;

  try {
    if (url.includes('youtube.com') || url.includes('youtu.be')) {
      const videoData = await getYouTubeStreamUrl(url);
      return res.json({
        success: true,
        url: videoData.streamUrl,
        title: videoData.title,
        thumbnail: videoData.thumbnail
      });
    }

    // Agar YouTube link nahi hai, toh aapka purana logic yahan chalega
    return res.json({ success: true, url: url });

  } catch (error) {
    console.error('Error fetching YouTube stream:', error.message);
    return res.status(500).json({
      success: false,
      error: 'Video fetch karne mein dikkat aayi: ' + error.message
    });
  }
});


router.get("/download", async (req, res) => {
  const url = ValidateUrl(req.query.url);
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
const axios = require('axios');

// YouTube URL se video ID nikalne ka function
function extractYouTubeId(url) {
  const regExp = /^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/)([^#&?]*).*/;
  const match = url.match(regExp);
  return (match && match[2].length === 11) ? match[2] : null;
}

// Piped API se direct video stream URL lane ka function
async function getYouTubeStreamUrl(youtubeUrl) {
  const videoId = extractYouTubeId(youtubeUrl);
  if (!videoId) {
    throw new Error('Invalid YouTube URL');
  }

  const response = await axios.get(`https://pipedapi.kavin.rocks/streams/${videoId}`);
  const data = response.data;

  // Sabse pehla available MP4 ya video stream URL nikalein
  if (data.videoStreams && data.videoStreams.length > 0) {
    const mp4Stream = data.videoStreams.find(s => s.mimeType && s.mimeType.includes('video/mp4')) || data.videoStreams[0];
    return {
      title: data.title,
      thumbnail: data.thumbnailUrl,
      streamUrl: mp4Stream.url
    };
  }

  throw new Error('No video stream found');
}

export default router;

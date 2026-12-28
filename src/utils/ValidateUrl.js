import { AppError } from "../middleware/errorHandler.js";
// Only these hosts are allowed (SSRF protection). Add your own domain to ALLOWED_HOSTS.
const HOSTS = ["upload.wikimedia.org", "archive.org",
  ...(process.env.ALLOWED_HOSTS || "").split(",").map((h) => h.trim()).filter(Boolean)];

export function ValidateUrl(value) {
  if (typeof value !== "string" || !value || value.length > 2048)
    throw new AppError(400, "Enter a valid video URL.");
  let url;
  try { url = new URL(value); } catch { throw new AppError(400, "Invalid URL."); }
  const allowed = HOSTS.includes(url.hostname) || url.hostname.endsWith(".archive.org");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !allowed)
    throw new AppError(400, "Source not allowed. Use a direct file link from Wikimedia Commons, Internet Archive or your own host.");
  return url;
}

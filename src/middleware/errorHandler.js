export class AppError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  const fallback = status < 500 ? "Invalid request." : "Server error. Please try again.";
  res.status(status).json({ error: err instanceof AppError ? err.message : fallback });
}

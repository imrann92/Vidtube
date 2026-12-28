import express from "express";
import cors from "cors";
import api from "./src/routes/api.js";
import { limiter } from "./src/middleware/rateLimit.js";
import { errorHandler } from "./src/middleware/errorHandler.js";
import { startCleanup } from "./src/utils/cleanup.js";

const app = express();
const PORT = process.env.PORT || 3000;

app.disable("x-powered-by");
app.set("trust proxy", 1); // correct client IP behind the hosting proxy
// "*" allows local file testing; set your frontend URL in production
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || "*" }));
app.use(express.json({ limit: "5kb" }));
app.get("/health", (req, res) => res.json({ ok: true }));
app.use("/api", limiter, api);
app.use(errorHandler);

await startCleanup();
app.listen(PORT, () => console.log(`Server: http://localhost:${PORT}`));

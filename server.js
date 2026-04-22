import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import rateLimit from "express-rate-limit";
import pino from "pino";
import routes from "./src/routes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";
const MAX_JSON_BYTES = Number(process.env.MAX_JSON_BYTES || 128 * 1024);
const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS || 60 * 1000);
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 180);

const logger = pino({ level: process.env.LOG_LEVEL || "info" });

const app = express();

app.set("trust proxy", 1); // Trust first proxy if behind nginx

app.use(cors());

const limiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, next, options) => {
    res.status(options.statusCode).json({ ok: false, error: "Too many requests" });
  }
});

app.use(limiter);

// Security headers
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});

// JSON parser
app.use(express.json({ limit: MAX_JSON_BYTES }));

// Logging middleware
app.use((req, res, next) => {
  const startedAt = Date.now();
  res.on("finish", () => {
    const durationMs = Date.now() - startedAt;
    logger.info({
      method: req.method,
      url: req.originalUrl,
      status: res.statusCode,
      durationMs,
      ip: req.ip
    });
  });
  next();
});

// API Routes
app.use("/", routes);

// Serve static files
app.use(express.static(publicDir, {
  index: "index.html"
}));

// Fallback for SPA routing if needed (optional since we have specific routes)
app.use((req, res, next) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

// Global error handler
app.use((err, req, res, next) => {
  logger.error(err);
  const status = err.status || 500;
  const message = err.status ? err.message : "Server error";
  res.status(status).json({ ok: false, error: message });
});

const server = app.listen(PORT, HOST, () => {
  logger.info(`Receipt app running at http://${HOST}:${PORT}`);
});

function shutdown(signal) {
  logger.info(`${signal} received. Closing server...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

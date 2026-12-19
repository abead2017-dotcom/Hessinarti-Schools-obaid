import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { logger } from "./lib/logger.js";
import { appRouter } from "./routers.js";
import { createContext } from "./context.js";
import router from "./routes/index.js";

const app: Express = express();
app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) { return { id: req.id, method: req.method, url: req.url?.split("?")[0] }; },
      res(res) { return { statusCode: res.statusCode }; },
    },
  }),
);

const TRUSTED_ORIGINS = [
  /^https?:\/\/localhost(:\d+)?$/,
  /\.replit\.dev$/,
  /\.repl\.co$/,
  /\.run\.app$/,
];
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (TRUSTED_ORIGINS.some((re) => re.test(origin))) return cb(null, true);
      cb(null, false);
    },
    credentials: true,
  }),
);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ limit: "10mb", extended: true }));

app.use("/api/trpc", createExpressMiddleware({ router: appRouter, createContext }));
app.use("/api", router);

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const candidateStaticDirs = [
  path.resolve(currentDir, "../../hussinarti/dist/public"),
  path.resolve(process.cwd(), "artifacts/hussinarti/dist/public"),
];
const staticDir = candidateStaticDirs.find((dir) => fs.existsSync(dir));

if (staticDir) {
  app.use(express.static(staticDir));
  app.get(/.*/, (req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    res.sendFile(path.join(staticDir, "index.html"));
  });
} else {
  logger.warn({ candidateStaticDirs }, "Frontend build directory not found; serving API only");
}

export default app;

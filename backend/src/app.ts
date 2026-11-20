import crypto from "node:crypto";
import cookieParser from "cookie-parser";
import express, { Router } from "express";
import { pinoHttp } from "pino-http";
import { pool } from "./db";
import { logger } from "./lib/logger";
import { authenticate, passwordChanged } from "./middleware/auth.middleware";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware";
import { sameOriginOnly } from "./middleware/origin.middleware";
import { requestTransaction } from "./middleware/transaction.middleware";
import authRoutes from "./modules/auth/auth.routes";
import drawingRoutes from "./modules/drawings/drawing.routes";
import fileRoutes from "./modules/files/file.routes";
import lookupRoutes from "./modules/lookups/lookup.routes";
import partyRoutes from "./modules/parties/party.routes";
import projectRoutes from "./modules/projects/project.routes";
import publicRoutes from "./modules/public/public.routes";
import revisionRoutes from "./modules/revisions/revision.routes";
import userRoutes from "./modules/users/user.routes";

// Signed in, password changed. Each route declares its own role check
export const MODULES: Router[] = [
  userRoutes,
  partyRoutes,
  lookupRoutes,
  projectRoutes,
  drawingRoutes,
  revisionRoutes,
  fileRoutes,
];

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1); // behind nginx

  app.get("/healthz", (_req, res) => {
    res.json({ ok: true });
  });
  app.get("/readyz", async (_req, res) => {
    try {
      await pool.query("select 1");
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = (req.headers["x-request-id"] as string) || crypto.randomUUID();
        res.setHeader("X-Request-Id", id);
        return id;
      },
      customProps: (req) => ({ userId: (req as express.Request).user?.id }),
      // Method, path, status, duration; never query strings (presigned URLs) or cookies
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, path: String(req.url).split("?")[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    })
  );
  // Files never pass through the API, so bodies are small
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use((_req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    next();
  });

  const api = express.Router();
  // CSRF check, then one transaction per request (a change and its event together)
  api.use(sameOriginOnly, requestTransaction);
  api.use("/auth", authRoutes);
  api.use(publicRoutes);
  api.use(authenticate, passwordChanged);
  for (const router of MODULES) api.use(router);

  // The frontend is served by nginx, not here
  app.use("/api", api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

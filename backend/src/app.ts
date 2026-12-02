import path from "node:path";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { config } from "./config";
import { errorHandler, notFoundHandler } from "./middleware/error";
import authRouter from "./routes/auth";
import { channelsRouter, meetupsRouter, postsRouter, threadsRouter } from "./routes/community";
import contributionsRouter from "./routes/contributions";
import homeRouter from "./routes/home";
import { conversationsRouter, eventsRouter } from "./routes/messages";
import { adminRouter, modRouter, reportsRouter } from "./routes/moderation";
import routesRouter, { conditionsRouter } from "./routes/routes";
import sessionsRouter from "./routes/sessions";
import { meRouter, usersRouter } from "./routes/users";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors({ origin: config.corsOrigin === "*" ? true : config.corsOrigin.split(","), credentials: true }));
  app.use(express.json({ limit: "2mb" }));
  if (process.env.NODE_ENV !== "test") app.use(morgan("dev"));

  app.use("/uploads", express.static(path.resolve(config.uploadDir), { maxAge: "7d" }));
  app.get("/", (_req, res) =>
    res.json({
      name: "Viterail API",
      status: "running",
      try: ["/api/health", "/api/landing", "/api/routes", "/api/routes/kaliurang-forest-climb", "/api/weather"],
    }),
  );
  app.get("/api/health", (_req, res) => res.json({ ok: true }));

  app.use("/api/auth", authRouter);
  app.use("/api", homeRouter); // /landing, /weather, /home
  app.use("/api/routes", routesRouter);
  app.use("/api/conditions", conditionsRouter);
  app.use("/api/sessions", sessionsRouter);
  app.use("/api/contributions", contributionsRouter);
  app.use("/api/me", meRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/channels", channelsRouter);
  app.use("/api/threads", threadsRouter);
  app.use("/api/posts", postsRouter);
  app.use("/api/meetups", meetupsRouter);
  app.use("/api/conversations", conversationsRouter);
  app.use("/api/events", eventsRouter);
  app.use("/api/reports", reportsRouter);
  app.use("/api/mod", modRouter);
  app.use("/api/admin", adminRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

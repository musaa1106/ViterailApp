import { Router } from "express";
import type { ActivitySession, Prisma, Route } from "@prisma/client";
import { z } from "zod";
import { config } from "../config";
import { prisma } from "../db";
import { badRequest, conflict, notFound } from "../lib/errors";
import {
  cumulativeM,
  deriveDirections,
  elevationGainM,
  haversineM,
  projectOntoPath,
  type Direction,
  type LatLng,
} from "../lib/geo";
import { ah, pageQuery, pageResult, paginate, param, parse } from "../lib/http";
import { hhmm } from "../lib/sun";
import { me, requireAuth } from "../middleware/auth";
import { summarizeSession, type SessionFacts } from "../services/summary";

const router = Router();
router.use(requireAuth);

type TrackPoint = { lat: number; lng: number; ele?: number; t: number };
const trackOf = (s: ActivitySession) => s.track as unknown as TrackPoint[];
const json = (v: unknown) => v as Prisma.InputJsonValue;

async function ownSession(req: Parameters<typeof me>[0], id: string) {
  const s = await prisma.activitySession.findFirst({ where: { id, userId: me(req).id }, include: { route: true } });
  if (!s) throw notFound("Session");
  return s;
}

type SessionCore = Omit<ActivitySession, "track">;

function elapsedSec(s: SessionCore, now = Date.now()) {
  const end = s.endedAt?.getTime() ?? (s.status === "PAUSED" && s.pausedAt ? s.pausedAt.getTime() : now);
  return Math.max(0, Math.round((end - s.startedAt.getTime()) / 1000) - s.pausedDurationSec);
}

// POST /api/sessions — start a live session (optionally on a route)
router.post(
  "/",
  ah(async (req, res) => {
    const body = parse(
      z.object({
        routeId: z.string().optional(),
        activityType: z.enum(["RUNNING", "TRAIL_RUNNING", "ROAD_CYCLING", "GRAVEL_CYCLING", "MOUNTAIN_BIKING"]).optional(),
      }),
      req.body,
    );
    const active = await prisma.activitySession.findFirst({
      where: { userId: me(req).id, status: { in: ["ACTIVE", "PAUSED"] } },
    });
    if (active) throw conflict(`You already have a live session (${active.id}). Finish or discard it first.`);
    const route = body.routeId ? await prisma.route.findFirst({ where: { id: body.routeId, status: "APPROVED" } }) : null;
    if (body.routeId && !route) throw notFound("Route");
    const activityType = body.activityType ?? route?.activityType;
    if (!activityType) throw badRequest("activityType is required for a free session");
    const session = await prisma.activitySession.create({
      data: { userId: me(req).id, routeId: route?.id, activityType },
    });
    res.status(201).json(session);
  }),
);

router.get(
  "/active",
  ah(async (req, res) => {
    const s = await prisma.activitySession.findFirst({
      where: { userId: me(req).id, status: { in: ["ACTIVE", "PAUSED"] } },
      include: { route: { select: { id: true, name: true, slug: true, distanceKm: true } } },
    });
    res.json({ session: s ? { ...s, elapsedSec: elapsedSec(s) } : null });
  }),
);

const pointsBody = z.object({
  points: z
    .array(
      z.object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        ele: z.number().optional(),
        t: z.union([z.number(), z.string()]).transform((v) => (typeof v === "number" ? v : Date.parse(v))),
      }),
    )
    .min(1)
    .max(500),
});

/**
 * POST /api/sessions/:id/points — ingest GPS points, returns live navigation state (06):
 * progress, remaining distance, next turn, and the off-route alert.
 */
router.post(
  "/:id/points",
  ah(async (req, res) => {
    const s = await ownSession(req, param(req, "id"));
    if (s.status !== "ACTIVE") throw conflict(`Session is ${s.status.toLowerCase()}`);
    const { points } = parse(pointsBody, req.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: s.userId } });

    const track = trackOf(s);
    const prevLast = track.at(-1);
    let distanceM = s.distanceKm * 1000;
    let moving = s.movingTimeSec;
    const accepted: TrackPoint[] = [];
    const sorted = points.filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
    for (const p of sorted) {
      const prev = track.at(-1);
      if (prev && p.t <= prev.t) continue;
      if (prev) {
        const d = haversineM([prev.lat, prev.lng], [p.lat, p.lng]);
        const dt = (p.t - prev.t) / 1000;
        const speed = d / dt; // m/s
        if (speed > 30) continue; // GPS spike (>108 km/h) — drop
        distanceM += d;
        if (dt < 30 && speed > 0.3) moving += dt;
      }
      track.push(p);
      accepted.push(p);
    }

    const alert = { enabled: user.offRouteAlerts, distanceM: user.offRouteDistanceM, seconds: user.offRouteSeconds };
    // Walk every new point so an excursion that starts mid-batch is timed from its first off-route fix.
    let offRouteSince = s.offRouteSince;
    if (s.route) {
      const path = s.route.path as unknown as LatLng[];
      const cum = cumulativeM(path);
      for (const p of accepted) {
        const off = projectOntoPath([p.lat, p.lng], path, cum).distanceM > alert.distanceM;
        offRouteSince = off ? (offRouteSince ?? new Date(p.t)) : null;
      }
    }
    const wasActive =
      !!s.offRouteSince && !!prevLast && (prevLast.t - s.offRouteSince.getTime()) / 1000 >= alert.seconds;

    const gain = elevationGainM(track.map((p) => [p.lat, p.lng, p.ele ?? NaN] as LatLng).filter((p) => !Number.isNaN(p[2])));
    const nav = navigationState(s.route, track.at(-1), offRouteSince, wasActive, alert);

    const updated = await prisma.activitySession.update({
      where: { id: s.id },
      data: {
        track: json(track),
        distanceKm: +(distanceM / 1000).toFixed(3),
        movingTimeSec: Math.round(moving),
        elevationGainM: gain,
        progressPct: nav?.progressPct ?? 0,
        offRouteSince: nav?.offRouteSince ?? null,
        ...(nav?.offRoute.justTriggered && { offRouteEvents: { increment: 1 } }),
      },
    });

    res.json({
      sessionId: s.id,
      distanceKm: updated.distanceKm,
      movingTimeSec: updated.movingTimeSec,
      elapsedSec: elapsedSec(updated),
      elevationGainM: updated.elevationGainM,
      navigation: nav && { ...nav, offRouteSince: undefined },
    });
  }),
);

function navigationState(
  route: Route | null,
  last: TrackPoint | undefined,
  offRouteSince: Date | null, // already updated for this batch
  wasActive: boolean, // alert state before this batch
  alert: { enabled: boolean; distanceM: number; seconds: number },
) {
  if (!route || !last) return null;
  const path = route.path as unknown as LatLng[];
  const cum = cumulativeM(path);
  const total = cum.at(-1)!;
  const proj = projectOntoPath([last.lat, last.lng], path, cum);
  const isOff = proj.distanceM > alert.distanceM;
  const since = isOff ? (offRouteSince ?? new Date(last.t)) : null;
  const forSec = since ? Math.round((last.t - since.getTime()) / 1000) : 0;
  const active = alert.enabled && isOff && forSec >= alert.seconds;

  const steps = (route.directions as unknown as Direction[] | null) ?? deriveDirections(path);
  const upcoming = steps.filter((st) => st.km * 1000 > proj.alongM + 5);
  const next = upcoming[0];
  const then = upcoming[1];
  return {
    progressPct: +Math.min(100, (proj.alongM / total) * 100).toFixed(1),
    remainingKm: +Math.max(0, (total - proj.alongM) / 1000).toFixed(2),
    distanceFromRouteM: Math.round(proj.distanceM),
    nextStep: next ? { ...next, inM: Math.round(next.km * 1000 - proj.alongM) } : null,
    thenStep: then ?? null,
    offRouteSince: since,
    offRoute: {
      active,
      justTriggered: active && !wasActive,
      distanceM: Math.round(proj.distanceM),
      forSec,
      message: active
        ? `${Math.round(proj.distanceM)} m from the route for ${forSec} s. Head back toward the route — this alert clears when you rejoin.`
        : null,
    },
  };
}

// Pause / resume ("Session paused · Elapsed · Remaining")
router.post(
  "/:id/pause",
  ah(async (req, res) => {
    const s = await ownSession(req, param(req, "id"));
    if (s.status !== "ACTIVE") throw conflict(`Session is ${s.status.toLowerCase()}`);
    const updated = await prisma.activitySession.update({ where: { id: s.id }, data: { status: "PAUSED", pausedAt: new Date() } });
    const remainingKm = s.route ? +Math.max(0, s.route.distanceKm * (1 - s.progressPct / 100)).toFixed(1) : null;
    res.json({ ...updated, track: undefined, elapsedSec: elapsedSec(updated), remainingKm });
  }),
);

router.post(
  "/:id/resume",
  ah(async (req, res) => {
    const s = await ownSession(req, param(req, "id"));
    if (s.status !== "PAUSED" || !s.pausedAt) throw conflict("Session is not paused");
    const pausedFor = Math.round((Date.now() - s.pausedAt.getTime()) / 1000);
    const updated = await prisma.activitySession.update({
      where: { id: s.id },
      data: { status: "ACTIVE", pausedAt: null, pausedDurationSec: { increment: pausedFor } },
    });
    res.json({ ...updated, track: undefined, elapsedSec: elapsedSec(updated) });
  }),
);

router.post(
  "/:id/discard",
  ah(async (req, res) => {
    const s = await ownSession(req, param(req, "id"));
    if (s.status === "COMPLETED") throw conflict("Completed sessions can't be discarded");
    await prisma.activitySession.update({ where: { id: s.id }, data: { status: "ABANDONED", endedAt: new Date() } });
    res.json({ ok: true });
  }),
);

/** Per-km splits from the recorded track. */
function computeSplits(track: TrackPoint[]) {
  const splits: { km: number; speedKmh: number; gradePct?: number; durationSec: number }[] = [];
  let acc = 0;
  let kmStart = track[0];
  let kmStartDist = 0;
  for (let i = 1; i < track.length; i++) {
    acc += haversineM([track[i - 1].lat, track[i - 1].lng], [track[i].lat, track[i].lng]);
    const isLast = i === track.length - 1;
    if (acc - kmStartDist >= 1000 || (isLast && acc - kmStartDist > 200)) {
      const dist = acc - kmStartDist;
      const dt = (track[i].t - kmStart.t) / 1000;
      const ele0 = kmStart.ele;
      const ele1 = track[i].ele;
      splits.push({
        km: splits.length + 1,
        durationSec: Math.round(dt),
        speedKmh: +((dist / 1000) / (dt / 3600)).toFixed(1),
        ...(ele0 !== undefined && ele1 !== undefined && { gradePct: +(((ele1 - ele0) / dist) * 100).toFixed(1) }),
      });
      kmStart = track[i];
      kmStartDist = acc;
    }
  }
  return splits;
}

// POST /api/sessions/:id/finish — complete + performance summary (07)
router.post(
  "/:id/finish",
  ah(async (req, res) => {
    const s = await ownSession(req, param(req, "id"));
    if (s.status === "COMPLETED") throw conflict("Session already completed");
    if (s.status === "ABANDONED") throw conflict("Session was discarded");
    const now = new Date();
    const pausedExtra = s.status === "PAUSED" && s.pausedAt ? Math.round((now.getTime() - s.pausedAt.getTime()) / 1000) : 0;
    const track = trackOf(s);
    const splits = track.length > 1 ? computeSplits(track) : [];
    const speeds = splits.map((x) => x.speedKmh).filter((v) => v > 0);
    const mean = speeds.reduce((a, b) => a + b, 0) / (speeds.length || 1);
    const sd = Math.sqrt(speeds.reduce((a, b) => a + (b - mean) ** 2, 0) / (speeds.length || 1));
    const consistencyPct = speeds.length > 1 ? Math.max(0, Math.round(100 - (sd / mean) * 100)) : 100;

    // Hardest = 3 km window with the steepest average grade.
    let hardest: SessionFacts["hardest"];
    for (let i = 0; i + 3 <= splits.length; i++) {
      const w = splits.slice(i, i + 3);
      if (w.some((x) => x.gradePct === undefined)) continue;
      const g = w.reduce((a, x) => a + (x.gradePct ?? 0), 0) / 3;
      if (!hardest || g > hardest.avgGradePct) {
        hardest = { fromKm: w[0].km - 1, toKm: w[2].km, avgGradePct: +g.toFixed(1), speedKmh: +(w.reduce((a, x) => a + x.speedKmh, 0) / 3).toFixed(1) };
      }
    }
    if (hardest && hardest.avgGradePct < 3) hardest = undefined;

    const previous = s.routeId
      ? await prisma.activitySession.findMany({
          where: { userId: s.userId, routeId: s.routeId, status: "COMPLETED", id: { not: s.id } },
          select: { summary: true },
        })
      : [];
    const prevBest = previous
      .map((p) => (p.summary as { consistencyPct?: number } | null)?.consistencyPct)
      .filter((v): v is number => typeof v === "number");
    const conditions = s.routeId
      ? await prisma.conditionReport.findMany({ where: { routeId: s.routeId, status: "ACTIVE" }, select: { title: true } })
      : [];

    const movingTimeSec = s.movingTimeSec || elapsedSec({ ...s, endedAt: now, pausedDurationSec: s.pausedDurationSec + pausedExtra });
    const facts: SessionFacts = {
      routeName: s.route?.name,
      activityType: s.activityType,
      distanceKm: +s.distanceKm.toFixed(2),
      movingTimeSec,
      elevationGainM: s.elevationGainM,
      avgSpeedKmh: movingTimeSec ? +(s.distanceKm / (movingTimeSec / 3600)).toFixed(1) : 0,
      splits: splits.map(({ km, speedKmh, gradePct }) => ({ km, speedKmh, gradePct })),
      consistencyPct,
      hardest,
      conditions: conditions.map((c) => c.title),
      previousBestConsistencyPct: prevBest.length ? Math.max(...prevBest) : undefined,
      startedAtLocal: hhmm(s.startedAt, config.region.tzOffsetHours),
    };
    const summary = summarizeSession(facts);

    const updated = await prisma.activitySession.update({
      where: { id: s.id },
      data: {
        status: "COMPLETED",
        endedAt: now,
        pausedAt: null,
        pausedDurationSec: { increment: pausedExtra },
        movingTimeSec,
        offRouteSince: null,
        summary: json({ ...summary, consistencyPct, splits, hardest: hardest ?? null }),
      },
    });
    res.json(presentSession(updated, s.route));
  }),
);

function presentSession(s: SessionCore, route?: Pick<Route, "id" | "name" | "slug"> | null) {
  return {
    ...s,
    elapsedSec: elapsedSec(s),
    avgSpeedKmh: s.movingTimeSec ? +(s.distanceKm / (s.movingTimeSec / 3600)).toFixed(1) : 0,
    route: route ? { id: route.id, name: route.name, slug: route.slug } : null,
  };
}

// GET /api/sessions — history ("Recent sessions · View all 64")
router.get(
  "/",
  ah(async (req, res) => {
    const q = parse(pageQuery, req.query);
    const rows = await prisma.activitySession.findMany({
      where: { userId: me(req).id, status: "COMPLETED" },
      orderBy: { startedAt: "desc" },
      omit: { track: true },
      include: { route: { select: { id: true, name: true, slug: true } } },
      ...paginate(q),
    });
    const page = pageResult(rows, q.limit);
    res.json({ ...page, items: page.items.map((s) => presentSession(s, s.route)) });
  }),
);

router.get(
  "/:id",
  ah(async (req, res) => {
    const s = await ownSession(req, param(req, "id"));
    res.json(presentSession(s, s.route));
  }),
);

export default router;

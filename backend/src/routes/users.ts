import { Router } from "express";
import { z } from "zod";
import { config } from "../config";
import { prisma } from "../db";
import { notFound } from "../lib/errors";
import { ah, pageQuery, pageResult, paginate, param, parse } from "../lib/http";
import { imageUpload, publicUrl } from "../lib/upload";
import { me, requireAuth } from "../middleware/auth";
import { activeConditionsInclude, presentRouteCards, userCard } from "../services/routePresenter";
import { presentSelf, selfSelect } from "./auth";

export const meRouter = Router();
meRouter.use(requireAuth);

const Activity = z.enum(["RUNNING", "TRAIL_RUNNING", "ROAD_CYCLING", "GRAVEL_CYCLING", "MOUNTAIN_BIKING"]);

/** Profile header stats: saved routes · contributions · sessions · total distance. */
export async function profileStats(userId: string) {
  const [saved, contributions, sessions, distance] = await Promise.all([
    prisma.savedRoute.count({ where: { userId } }),
    prisma.route.count({ where: { authorId: userId } }),
    prisma.activitySession.count({ where: { userId, status: "COMPLETED" } }),
    prisma.activitySession.aggregate({ where: { userId, status: "COMPLETED" }, _sum: { distanceKm: true } }),
  ]);
  return {
    savedRoutes: saved,
    contributions,
    sessions,
    totalDistanceKm: Math.round(distance._sum.distanceKm ?? 0),
  };
}

meRouter.get(
  "/",
  ah(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: me(req).id }, select: selfSelect });
    res.json({ user: presentSelf(user), stats: await profileStats(user.id) });
  }),
);

// PATCH /api/me — "Edit profile"
meRouter.patch(
  "/",
  ah(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().trim().min(2).max(60).optional(),
        bio: z.string().max(280).nullable().optional(),
        regency: z.enum(["Sleman", "Yogyakarta", "Bantul", "Gunungkidul", "Kulon Progo"]).nullable().optional(),
        activities: z.array(Activity).max(5).optional(),
        weeklyGoalKm: z.number().min(0).max(2000).optional(),
      }),
      req.body,
    );
    const { activities, ...rest } = body;
    const user = await prisma.user.update({
      where: { id: me(req).id },
      data: { ...rest, ...(activities && { activities: activities.join(",") }) },
      select: selfSelect,
    });
    res.json({ user: presentSelf(user) });
  }),
);

// POST /api/me/avatar — "Change photo"
meRouter.post(
  "/avatar",
  imageUpload.single("avatar"),
  ah(async (req, res) => {
    if (!req.file) throw notFound("Uploaded file");
    const user = await prisma.user.update({
      where: { id: me(req).id },
      data: { avatarUrl: publicUrl(req.file.filename) },
      select: selfSelect,
    });
    res.json({ user: presentSelf(user) });
  }),
);

// PATCH /api/me/preferences — "Alerts & notifications"
meRouter.patch(
  "/preferences",
  ah(async (req, res) => {
    const body = parse(
      z.object({
        offRouteAlerts: z.boolean().optional(),
        offRouteDistanceM: z.number().int().min(20).max(500).optional(),
        offRouteSeconds: z.number().int().min(5).max(300).optional(),
        hazardAlerts: z.boolean().optional(),
        groupMessageAlerts: z.boolean().optional(),
        pushEnabled: z.boolean().optional(),
        lightingTips: z.boolean().optional(),
      }),
      req.body,
    );
    const user = await prisma.user.update({ where: { id: me(req).id }, data: body, select: selfSelect });
    res.json({ user: presentSelf(user) });
  }),
);

// GET /api/me/saved — "My routes"
meRouter.get(
  "/saved",
  ah(async (req, res) => {
    const rows = await prisma.savedRoute.findMany({
      where: { userId: me(req).id, route: { status: "APPROVED" } },
      orderBy: { createdAt: "desc" },
      include: { route: { include: activeConditionsInclude } },
    });
    res.json({ items: await presentRouteCards(rows.map((r) => r.route), { userId: me(req).id }) });
  }),
);

// GET /api/me/history — "Routes you viewed recently"
meRouter.get(
  "/history",
  ah(async (req, res) => {
    const rows = await prisma.routeView.findMany({
      where: { userId: me(req).id, route: { status: "APPROVED" } },
      orderBy: { viewedAt: "desc" },
      take: 20,
      include: { route: { include: activeConditionsInclude } },
    });
    const cards = await presentRouteCards(rows.map((r) => r.route), { userId: me(req).id });
    res.json({ items: cards.map((c, i) => ({ ...c, viewedAt: rows[i].viewedAt })) });
  }),
);

// GET /api/me/contributions — "1 pending · 7 approved · 1 rejected" + moderator notes
meRouter.get(
  "/contributions",
  ah(async (req, res) => {
    const userId = me(req).id;
    const routeRef = { select: { id: true, name: true, slug: true } } as const;
    const [rows, reviews, photos, pois] = await Promise.all([
      prisma.route.findMany({
        where: { authorId: userId },
        orderBy: { createdAt: "desc" },
        omit: { path: true, directions: true },
        include: { _count: { select: { views: true, photos: true } } },
      }),
      prisma.review.findMany({ where: { userId }, orderBy: { updatedAt: "desc" }, include: { route: routeRef } }),
      prisma.routePhoto.findMany({
        where: { uploaderId: userId },
        orderBy: { createdAt: "desc" },
        take: 60,
        include: { route: routeRef, poi: { select: { id: true, name: true } } },
      }),
      prisma.pointOfInterest.findMany({ where: { addedById: userId }, orderBy: { createdAt: "desc" }, include: { route: routeRef } }),
    ]);
    const counts = { pending: 0, approved: 0, rejected: 0, draft: 0 };
    for (const r of rows) counts[r.status.toLowerCase() as keyof typeof counts]++;
    res.json({
      counts,
      items: rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        status: r.status,
        source: r.source,
        activityType: r.activityType,
        distanceKm: r.distanceKm,
        createdAt: r.createdAt,
        reviewedAt: r.reviewedAt,
        moderatorNote: r.rejectionReason,
        viewCount: r.viewCount,
      })),
      reviews: reviews.map((r) => ({ id: r.id, rating: r.rating, body: r.body, updatedAt: r.updatedAt, route: r.route })),
      photos: photos.map((p) => ({ id: p.id, url: p.url, status: p.status, createdAt: p.createdAt, route: p.route, poi: p.poi, reviewId: p.reviewId })),
      pois: pois.map((p) => ({ id: p.id, name: p.name, type: p.type, kmMark: p.kmMark, createdAt: p.createdAt, route: p.route })),
    });
  }),
);

/** Weekly activity card: km per day (Mon–Sun), goal, sessions, climb, moving time. */
export async function weeklyActivity(userId: string, now = new Date()) {
  const tz = config.region.tzOffsetHours * 3_600_000;
  const local = new Date(now.getTime() + tz);
  const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
  const weekStart = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - dow) - tz);
  const [user, sessions] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { weeklyGoalKm: true } }),
    prisma.activitySession.findMany({
      where: { userId, status: "COMPLETED", startedAt: { gte: weekStart } },
      select: { startedAt: true, distanceKm: true, elevationGainM: true, movingTimeSec: true },
    }),
  ]);
  const days = Array.from({ length: 7 }, (_, i) => ({ day: "MTWTFSS"[i], km: 0 }));
  for (const s of sessions) {
    const d = Math.floor((s.startedAt.getTime() - weekStart.getTime()) / 86_400_000);
    if (d >= 0 && d < 7) days[d].km = +(days[d].km + s.distanceKm).toFixed(1);
  }
  return {
    weekStart,
    totalKm: +sessions.reduce((a, s) => a + s.distanceKm, 0).toFixed(1),
    goalKm: user.weeklyGoalKm,
    sessions: sessions.length,
    climbedM: Math.round(sessions.reduce((a, s) => a + s.elevationGainM, 0)),
    movingTimeSec: sessions.reduce((a, s) => a + s.movingTimeSec, 0),
    days,
  };
}

meRouter.get(
  "/activity/week",
  ah(async (req, res) => {
    res.json(await weeklyActivity(me(req).id));
  }),
);

// Notifications
meRouter.get(
  "/notifications",
  ah(async (req, res) => {
    const q = parse(pageQuery, req.query);
    const rows = await prisma.notification.findMany({
      where: { userId: me(req).id },
      orderBy: { createdAt: "desc" },
      ...paginate(q),
    });
    const unread = await prisma.notification.count({ where: { userId: me(req).id, readAt: null } });
    res.json({ ...pageResult(rows, q.limit), unread });
  }),
);

meRouter.post(
  "/notifications/read",
  ah(async (req, res) => {
    const { ids } = parse(z.object({ ids: z.array(z.string()).optional() }), req.body ?? {});
    const result = await prisma.notification.updateMany({
      where: { userId: me(req).id, readAt: null, ...(ids && { id: { in: ids } }) },
      data: { readAt: new Date() },
    });
    res.json({ updated: result.count });
  }),
);

// ── Public profiles & people search
export const usersRouter = Router();

// GET /api/users/search?q= — "Search people and groups"
usersRouter.get(
  "/search",
  requireAuth,
  ah(async (req, res) => {
    const { q } = parse(z.object({ q: z.string().trim().min(1) }), req.query);
    const users = await prisma.user.findMany({
      where: { status: "ACTIVE", OR: [{ name: { contains: q, mode: "insensitive" } }, { handle: { contains: q, mode: "insensitive" } }] },
      take: 20,
      ...userCard,
    });
    res.json({ items: users });
  }),
);

usersRouter.get(
  "/:handle",
  ah(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { handle: param(req, "handle") },
      select: { id: true, name: true, handle: true, avatarUrl: true, bio: true, regency: true, activities: true, role: true, createdAt: true },
    });
    if (!user) throw notFound("User");
    const routes = await prisma.route.findMany({
      where: { authorId: user.id, status: "APPROVED" },
      include: activeConditionsInclude,
      orderBy: { publishedAt: "desc" },
      take: 12,
    });
    res.json({
      user: presentSelf(user),
      stats: await profileStats(user.id),
      routes: await presentRouteCards(routes),
    });
  }),
);

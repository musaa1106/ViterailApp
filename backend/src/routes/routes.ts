import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { config } from "../config";
import { prisma } from "../db";
import { badRequest, forbidden, notFound } from "../lib/errors";
import { deriveDirections, elevationProfile, haversineM, type Direction, type LatLng } from "../lib/geo";
import { ah, pageQuery, pageResult, paginate, param, parse } from "../lib/http";
import { imageUpload, publicUrl } from "../lib/upload";
import { isModerator, me, optionalAuth, requireAuth } from "../middleware/auth";
import { publish, publishRoute } from "../services/events";
import { logModeration, notify } from "../services/notify";
import {
  activeConditionsInclude,
  presentRouteCards,
  publicPath,
  ratingsFor,
  userCard,
} from "../services/routePresenter";
import { getConditions } from "../services/weather";

const router = Router();

const Activity = z.enum(["RUNNING", "TRAIL_RUNNING", "ROAD_CYCLING", "GRAVEL_CYCLING", "MOUNTAIN_BIKING"]);
const SurfaceE = z.enum(["ASPHALT", "GRAVEL", "DIRT", "MIXED"]);
const Traffic = z.enum(["LOW", "MEDIUM", "HIGH"]);
const LightingE = z.enum(["WELL_LIT", "PARTLY_LIT", "UNLIT"]);
/** Comma-separated enum list in a query string, e.g. ?surface=ASPHALT,GRAVEL */
const csv = <O extends string>(item: z.ZodType<O, string>) =>
  z
    .string()
    .optional()
    .transform((s) => (s ? s.split(",").filter(Boolean) : undefined))
    .pipe(z.array(item).optional());

/** Elevation-gain buckets used by the "Elevation gain" filter chips. */
const ELEVATION_BUCKETS = {
  FLAT: { lt: 150 },
  ROLLING: { gte: 150, lt: 400 },
  HILLY: { gte: 400, lt: 800 },
  MOUNTAIN: { gte: 800 },
} as const;

const listQuery = z.object({
  q: z.string().trim().optional(),
  activity: csv(Activity),
  surface: csv(SurfaceE),
  traffic: csv(Traffic),
  lighting: csv(LightingE),
  elevation: csv(z.enum(["FLAT", "ROLLING", "HILLY", "MOUNTAIN"])),
  regency: z.string().optional(),
  minKm: z.coerce.number().min(0).optional(),
  maxKm: z.coerce.number().positive().optional(),
  lat: z.coerce.number().optional(),
  lng: z.coerce.number().optional(),
  sort: z.enum(["popular", "rating", "distance", "newest", "nearest"]).default("popular"),
  includePath: z.coerce.boolean().default(false),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

// GET /api/routes — Explore (map + list). Response includes total ("12 routes match your filters").
router.get(
  "/",
  optionalAuth,
  ah(async (req, res) => {
    const q = parse(listQuery, req.query);
    const where: Prisma.RouteWhereInput = {
      status: "APPROVED",
      ...(q.activity && { activityType: { in: q.activity } }),
      ...(q.surface && { surface: { in: q.surface } }),
      ...(q.traffic && { trafficDensity: { in: q.traffic } }),
      ...(q.lighting && { lighting: { in: q.lighting } }),
      ...(q.regency && { regency: q.regency }),
      ...((q.minKm !== undefined || q.maxKm !== undefined) && {
        distanceKm: { ...(q.minKm !== undefined && { gte: q.minKm }), ...(q.maxKm !== undefined && { lte: q.maxKm }) },
      }),
      ...(q.elevation && { OR: q.elevation.map((b) => ({ elevationGainM: ELEVATION_BUCKETS[b] })) }),
      ...(q.q && {
        AND: [
          {
            OR: [
              { name: { contains: q.q, mode: "insensitive" } },
              { area: { contains: q.q, mode: "insensitive" } },
              { regency: { contains: q.q, mode: "insensitive" } },
            ],
          },
        ],
      }),
    };

    const rows = await prisma.route.findMany({
      where,
      include: { ...activeConditionsInclude, _count: { select: { savedBy: true, sessions: true } } },
    });
    const ratings = await ratingsFor(rows.map((r) => r.id));
    const origin: LatLng | null = q.lat !== undefined && q.lng !== undefined ? [q.lat, q.lng] : null;
    const startOf = (r: (typeof rows)[number]) => (r.path as unknown as LatLng[])[0];
    const popularity = (r: (typeof rows)[number]) =>
      r.viewCount + r._count.savedBy * 5 + r._count.sessions * 3 + (ratings.get(r.id)?.reviewCount ?? 0) * 4;

    const sorters: Record<typeof q.sort, (a: (typeof rows)[number], b: (typeof rows)[number]) => number> = {
      popular: (a, b) => popularity(b) - popularity(a),
      rating: (a, b) => (ratings.get(b.id)?.rating ?? 0) - (ratings.get(a.id)?.rating ?? 0),
      distance: (a, b) => a.distanceKm - b.distanceKm,
      newest: (a, b) => (b.publishedAt ?? b.createdAt).getTime() - (a.publishedAt ?? a.createdAt).getTime(),
      nearest: (a, b) => (origin ? haversineM(origin, startOf(a)) - haversineM(origin, startOf(b)) : 0),
    };
    rows.sort(sorters[q.sort]);

    const page = rows.slice(q.offset, q.offset + q.limit);
    const items = await presentRouteCards(page, { userId: req.user?.id, includePreviewPath: q.includePath });
    res.json({
      total: rows.length,
      items: items.map((it) => {
        const r = page.find((p) => p.id === it.id)!;
        return origin ? { ...it, distanceFromYouKm: +(haversineM(origin, startOf(r)) / 1000).toFixed(1) } : it;
      }),
    });
  }),
);

// GET /api/routes/:idOrSlug — Route Detail
router.get(
  "/:idOrSlug",
  optionalAuth,
  ah(async (req, res) => {
    const key = param(req, "idOrSlug");
    const viewerId = req.user?.id;
    // Approved photos, plus the viewer's own photos still waiting for a moderator.
    const visiblePhotos: Prisma.RoutePhotoWhereInput = {
      OR: [{ status: "APPROVED" }, ...(viewerId ? [{ status: "PENDING" as const, uploaderId: viewerId }] : [])],
    };
    const photoFields = { id: true, url: true, caption: true, status: true } as const;
    const route = await prisma.route.findFirst({
      where: { OR: [{ id: key }, { slug: key }] },
      include: {
        author: userCard,
        pois: {
          orderBy: { kmMark: "asc" },
          include: { addedBy: userCard, photos: { where: visiblePhotos, orderBy: { createdAt: "asc" }, select: photoFields } },
        },
        photos: { where: { status: "APPROVED" }, orderBy: { createdAt: "desc" }, take: 12, include: { uploader: userCard } },
        reviews: {
          orderBy: { createdAt: "desc" },
          take: 5,
          include: { user: userCard, photos: { where: visiblePhotos, orderBy: { createdAt: "asc" }, select: photoFields } },
        },
        comments: { where: { removedAt: null }, orderBy: { createdAt: "desc" }, take: 50, include: { user: userCard } },
        conditions: {
          where: { status: "ACTIVE" },
          orderBy: { createdAt: "desc" },
          include: { user: userCard, _count: { select: { confirmations: true } } },
        },
        _count: { select: { savedBy: true, photos: { where: { status: "APPROVED" } } } },
      },
    });
    const canSeeUnpublished = route && (route.authorId === req.user?.id || isModerator(req.user));
    if (!route || (route.status !== "APPROVED" && !canSeeUnpublished)) throw notFound("Route");

    const [ratings, savedRow, weather, myReview] = await Promise.all([
      ratingsFor([route.id]),
      req.user ? prisma.savedRoute.findUnique({ where: { userId_routeId: { userId: req.user.id, routeId: route.id } } }) : null,
      getConditions(route.regency),
      viewerId
        ? prisma.review.findUnique({
            where: { routeId_userId: { routeId: route.id, userId: viewerId } },
            include: { user: userCard, photos: { where: visiblePhotos, orderBy: { createdAt: "asc" }, select: photoFields } },
          })
        : null,
    ]);

    if (route.status === "APPROVED") {
      await prisma.route.update({ where: { id: route.id }, data: { viewCount: { increment: 1 } } });
      if (req.user) {
        await prisma.routeView.upsert({
          where: { userId_routeId: { userId: req.user.id, routeId: route.id } },
          create: { userId: req.user.id, routeId: route.id },
          update: { viewedAt: new Date() },
        });
      }
    }

    const path = publicPath(route);
    const flaggedDark = route.conditions.some((c) => c.type === "LIGHTING");
    const lightingWarning = flaggedDark
      ? "Riders have reported poor lighting on this route recently. Go during daylight hours."
      : route.lighting !== "WELL_LIT"
        ? (route.lightingNote ?? "Parts of this route are poorly lit. Ride or run in daylight hours.")
        : null;
    const { path: _raw, ...rest } = route;
    res.json({
      ...rest,
      path,
      rating: ratings.get(route.id)?.rating ?? null,
      reviewCount: ratings.get(route.id)?.reviewCount ?? 0,
      saveCount: route._count.savedBy,
      photoCount: route._count.photos,
      saved: !!savedRow,
      elevationProfile: elevationProfile(path),
      comments: [...route.comments].reverse(), // oldest first, so the thread reads top to bottom
      myReview,
      conditions: route.conditions.map(({ _count, ...c }) => ({ ...c, confirmations: _count.confirmations })),
      bestTime: { ...weather.bestTime, sunrise: weather.sunrise, sunset: weather.sunset, rainWarning: weather.rainWarning },
      lightingWarning,
    });
  }),
);

// GET /api/routes/:id/directions — Turn-by-turn preview (05)
router.get(
  "/:id/directions",
  optionalAuth,
  ah(async (req, res) => {
    const key = param(req, "id");
    const route = await prisma.route.findFirst({ where: { OR: [{ id: key }, { slug: key }], status: "APPROVED" } });
    if (!route) throw notFound("Route");
    const path = route.path as unknown as LatLng[];
    const steps = (route.directions as unknown as Direction[] | null) ?? deriveDirections(path);
    const prefs = req.user
      ? await prisma.user.findUnique({
          where: { id: req.user.id },
          select: { offRouteAlerts: true, offRouteDistanceM: true, offRouteSeconds: true },
        })
      : null;
    res.json({
      routeId: route.id,
      name: route.name,
      distanceKm: route.distanceKm,
      estDurationMin: route.estDurationMin,
      elevationGainM: route.elevationGainM,
      path,
      steps,
      offRouteAlert: {
        enabled: prefs?.offRouteAlerts ?? true,
        distanceM: prefs?.offRouteDistanceM ?? config.offRoute.distanceM,
        seconds: prefs?.offRouteSeconds ?? config.offRoute.seconds,
      },
    });
  }),
);

// ── Save / unsave ("Saved to My routes")
router.post(
  "/:id/save",
  requireAuth,
  ah(async (req, res) => {
    const routeId = param(req, "id");
    await prisma.route.findFirstOrThrow({ where: { id: routeId, status: "APPROVED" } });
    await prisma.savedRoute.upsert({
      where: { userId_routeId: { userId: me(req).id, routeId } },
      create: { userId: me(req).id, routeId },
      update: {},
    });
    res.json({ saved: true });
  }),
);

router.delete(
  "/:id/save",
  requireAuth,
  ah(async (req, res) => {
    await prisma.savedRoute.deleteMany({ where: { userId: me(req).id, routeId: param(req, "id") } });
    res.json({ saved: false });
  }),
);

// ── Reviews
router.get(
  "/:id/reviews",
  ah(async (req, res) => {
    const q = parse(pageQuery, req.query);
    const rows = await prisma.review.findMany({
      where: { routeId: param(req, "id") },
      orderBy: { createdAt: "desc" },
      include: { user: userCard },
      ...paginate(q),
    });
    res.json(pageResult(rows, q.limit));
  }),
);

router.post(
  "/:id/reviews",
  requireAuth,
  ah(async (req, res) => {
    const body = parse(z.object({ rating: z.number().int().min(1).max(5), body: z.string().max(2000).default("") }), req.body);
    const routeId = param(req, "id");
    await prisma.route.findFirstOrThrow({ where: { id: routeId, status: "APPROVED" } });
    const review = await prisma.review.upsert({
      where: { routeId_userId: { routeId, userId: me(req).id } },
      create: { routeId, userId: me(req).id, ...body },
      update: body,
      include: { user: userCard },
    });
    res.status(201).json(review);
  }),
);

// ── Photos (pending moderation before they appear)
router.post(
  "/:id/photos",
  requireAuth,
  imageUpload.array("photos", 10),
  ah(async (req, res) => {
    const routeId = param(req, "id");
    const route = await prisma.route.findUniqueOrThrow({ where: { id: routeId } });
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const caption = typeof req.body.caption === "string" ? req.body.caption.slice(0, 200) : undefined;
    const reviewId = typeof req.body.reviewId === "string" && req.body.reviewId ? req.body.reviewId : undefined;
    const poiId = typeof req.body.poiId === "string" && req.body.poiId ? req.body.poiId : undefined;
    // Only the author may attach photos to a route that isn't published yet.
    if (route.status !== "APPROVED" && route.authorId !== me(req).id) throw notFound("Route");
    if (!files.length) throw badRequest("Choose at least one photo");
    // Photos for a review must go on your own review; photos for a point of interest must be on this route.
    if (reviewId && !(await prisma.review.findFirst({ where: { id: reviewId, routeId, userId: me(req).id } }))) throw notFound("Review");
    if (poiId && !(await prisma.pointOfInterest.findFirst({ where: { id: poiId, routeId } }))) throw notFound("Point of interest");
    // All photos are reviewed by a moderator; ones on a pending submission are reviewed with the route.
    const photos = await prisma.$transaction(
      files.map((f) =>
        prisma.routePhoto.create({
          data: { routeId, uploaderId: me(req).id, url: publicUrl(f.filename), caption, reviewId, poiId, status: "PENDING" },
        }),
      ),
    );
    res.status(201).json({ items: photos, message: "Thanks! Photos appear once a moderator approves them." });
  }),
);

// ── Points of interest ("Drop a pin" → appears on the route's map straight away)
const poiBody = z.object({
  type: z.enum(["WATER", "WARUNG", "REPAIR", "VIEWPOINT", "TOILET", "PARKING", "OTHER"]),
  name: z.string().trim().min(2).max(80),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  notes: z.string().trim().max(300).optional(),
});

/** Distance along the path (km) of the path point nearest to `p`, and how far `p` is from it (m). */
function nearestOnPath(path: LatLng[], p: LatLng) {
  let acc = 0;
  let best = { km: 0, offM: Infinity };
  path.forEach((pt, i) => {
    if (i) acc += haversineM(path[i - 1], pt);
    const d = haversineM(pt, p);
    if (d < best.offM) best = { km: acc / 1000, offM: d };
  });
  return best;
}

router.post(
  "/:id/pois",
  requireAuth,
  ah(async (req, res) => {
    const body = parse(poiBody, req.body);
    const routeId = param(req, "id");
    const route = await prisma.route.findFirstOrThrow({ where: { id: routeId, status: "APPROVED" } });
    const near = nearestOnPath(route.path as unknown as LatLng[], [body.lat, body.lng]);
    if (near.offM > 1000) throw badRequest("Drop the pin within 1 km of the route");
    const poi = await prisma.pointOfInterest.create({
      data: { ...body, routeId, kmMark: +near.km.toFixed(1), addedById: me(req).id },
      include: { addedBy: userCard, photos: { select: { id: true, url: true, caption: true, status: true } } },
    });
    res.status(201).json(poi);
  }),
);

// ── Discussion ("Share a condition update…" → "Update posted to the discussion")
router.get(
  "/:id/comments",
  ah(async (req, res) => {
    const q = parse(pageQuery, req.query);
    const rows = await prisma.routeComment.findMany({
      where: { routeId: param(req, "id"), removedAt: null },
      orderBy: { createdAt: "desc" },
      include: { user: userCard },
      ...paginate(q),
    });
    res.json(pageResult(rows, q.limit));
  }),
);

router.post(
  "/:id/comments",
  requireAuth,
  ah(async (req, res) => {
    const { body } = parse(z.object({ body: z.string().trim().min(1).max(2000) }), req.body);
    const routeId = param(req, "id");
    await prisma.route.findFirstOrThrow({ where: { id: routeId, status: "APPROVED" } });
    const comment = await prisma.routeComment.create({
      data: { routeId, userId: me(req).id, body },
      include: { user: userCard },
    });
    publishRoute(routeId, { type: "comment", routeId, comment });
    res.status(201).json(comment);
  }),
);

// ── Condition reports ("Report a condition" → warning banner)
const conditionBody = z.object({
  type: z.enum(["SLIPPERY", "FLOODING", "LANDSLIDE", "LIGHTING", "CONSTRUCTION", "TRAFFIC", "OTHER"]),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  title: z.string().trim().min(3).max(120),
  description: z.string().max(2000).default(""),
  kmStart: z.number().min(0).optional(),
  kmEnd: z.number().min(0).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  expiresInDays: z.number().int().min(1).max(60).optional(),
});

router.post(
  "/:id/conditions",
  requireAuth,
  ah(async (req, res) => {
    const { expiresInDays, ...body } = parse(conditionBody, req.body);
    const routeId = param(req, "id");
    const route = await prisma.route.findFirstOrThrow({ where: { id: routeId, status: "APPROVED" } });
    const report = await prisma.conditionReport.create({
      data: {
        ...body,
        routeId,
        userId: me(req).id,
        // Urgent reports go live immediately; others need community confirmations or a moderator.
        bannerLive: body.severity === "URGENT",
        expiresAt: new Date(Date.now() + (expiresInDays ?? 3) * 86_400_000),
      },
      include: { user: userCard },
    });
    await alertSavers(route.id, route.name, report.title, me(req).id);
    res.status(201).json(report);
  }),
);

/** Notify people who saved the route (respecting their "Hazards on saved routes" preference). */
async function alertSavers(routeId: string, routeName: string, title: string, exceptUserId: string) {
  const savers = await prisma.savedRoute.findMany({
    where: { routeId, userId: { not: exceptUserId }, user: { hazardAlerts: true } },
    select: { userId: true },
  });
  await Promise.all(
    savers.map((s) =>
      notify(s.userId, { type: "HAZARD_ON_SAVED_ROUTE", title, body: routeName, link: `/routes/${routeId}` }).then((n) =>
        publish(s.userId, { type: "hazard", routeId, report: n }),
      ),
    ),
  );
}

export const conditionsRouter = Router();

// POST /api/conditions/:id/confirm — "4 rider confirmations" → auto-publish banner
conditionsRouter.post(
  "/:id/confirm",
  requireAuth,
  ah(async (req, res) => {
    const reportId = param(req, "id");
    const report = await prisma.conditionReport.findUnique({ where: { id: reportId }, include: { route: true } });
    if (!report || report.status !== "ACTIVE") throw notFound("Active condition report");
    await prisma.conditionConfirmation.upsert({
      where: { reportId_userId: { reportId, userId: me(req).id } },
      create: { reportId, userId: me(req).id },
      update: {},
    });
    // Reporter counts as the first confirmation.
    const confirmations = (await prisma.conditionConfirmation.count({ where: { reportId } })) + 1;
    let bannerLive = report.bannerLive;
    if (!bannerLive && confirmations >= config.hazardBannerConfirmations) {
      bannerLive = true;
      await prisma.conditionReport.update({ where: { id: reportId }, data: { bannerLive: true } });
      await logModeration(
        null,
        "AUTO_BANNER",
        { type: "CONDITION", id: reportId },
        `System auto-published hazard banner on ${report.route.name} — ${confirmations} confirmations`,
      );
    }
    res.json({ confirmations, bannerLive });
  }),
);

// POST /api/conditions/:id/resolve — reporter or moderator marks it cleared
conditionsRouter.post(
  "/:id/resolve",
  requireAuth,
  ah(async (req, res) => {
    const report = await prisma.conditionReport.findUnique({ where: { id: param(req, "id") } });
    if (!report) throw notFound("Condition report");
    if (report.userId !== me(req).id && !isModerator(req.user)) throw forbidden();
    const updated = await prisma.conditionReport.update({
      where: { id: report.id },
      data: { status: "RESOLVED", bannerLive: false, resolvedAt: new Date() },
    });
    if (isModerator(req.user)) {
      await logModeration(me(req).id, "RESOLVE_CONDITION", { type: "CONDITION", id: report.id }, `resolved “${report.title}”`);
    }
    res.json(updated);
  }),
);

export default router;

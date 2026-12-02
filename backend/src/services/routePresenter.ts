import type { Prisma, Route } from "@prisma/client";
import { prisma } from "../db";
import { simplify, trimEnds, type LatLng } from "../lib/geo";

export const userCard = { select: { id: true, name: true, handle: true, avatarUrl: true } } as const;

/** Ratings + review counts for many routes in one query. */
export async function ratingsFor(routeIds: string[]) {
  if (!routeIds.length) return new Map<string, { rating: number | null; reviewCount: number }>();
  const rows = await prisma.review.groupBy({
    by: ["routeId"],
    where: { routeId: { in: routeIds } },
    _avg: { rating: true },
    _count: { _all: true },
  });
  return new Map(
    rows.map((r) => [
      r.routeId,
      { rating: r._avg.rating === null ? null : +r._avg.rating.toFixed(1), reviewCount: r._count._all },
    ]),
  );
}

export async function savedSet(userId: string | undefined, routeIds: string[]) {
  if (!userId || !routeIds.length) return new Set<string>();
  const rows = await prisma.savedRoute.findMany({ where: { userId, routeId: { in: routeIds } }, select: { routeId: true } });
  return new Set(rows.map((r) => r.routeId));
}

/** Public path: hides start/finish if the contributor asked, and simplifies for previews. */
export function publicPath(route: Pick<Route, "path" | "hideEndpoints">, preview = false): LatLng[] {
  let path = route.path as unknown as LatLng[];
  if (route.hideEndpoints) path = trimEnds(path, 200);
  return preview ? simplify(path, 25).map((p) => [p[0], p[1]] as LatLng) : path;
}

type RouteWithConditions = Route & {
  conditions?: { id: string; type: string; severity: string; title: string; createdAt: Date }[];
};

/** Card shape used by Explore list/map, Home and Profile. */
export async function presentRouteCards(
  routes: RouteWithConditions[],
  opts: { userId?: string; includePreviewPath?: boolean } = {},
) {
  const ids = routes.map((r) => r.id);
  const [ratings, saved] = await Promise.all([ratingsFor(ids), savedSet(opts.userId, ids)]);
  return routes.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    activityType: r.activityType,
    area: r.area,
    regency: r.regency,
    distanceKm: r.distanceKm,
    elevationGainM: r.elevationGainM,
    surface: r.surface,
    trafficDensity: r.trafficDensity,
    lighting: r.lighting,
    estDurationMin: r.estDurationMin,
    coverPhotoUrl: r.coverPhotoUrl,
    rating: ratings.get(r.id)?.rating ?? null,
    reviewCount: ratings.get(r.id)?.reviewCount ?? 0,
    saved: saved.has(r.id),
    latestCondition: r.conditions?.[0] ?? null,
    ...(opts.includePreviewPath ? { previewPath: publicPath(r, true) } : {}),
  }));
}

/** Include active conditions (newest first) when loading routes for cards. */
export const activeConditionsInclude = {
  conditions: {
    where: { status: "ACTIVE" },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { id: true, type: true, severity: true, title: true, createdAt: true },
  },
} satisfies Prisma.RouteInclude;

/** Estimated duration from activity type + distance + climb (Naismith-style). */
export function estimateDurationMin(activity: string, distanceKm: number, gainM: number) {
  const speeds: Record<string, number> = {
    RUNNING: 10,
    TRAIL_RUNNING: 8,
    ROAD_CYCLING: 22,
    GRAVEL_CYCLING: 16,
    MOUNTAIN_BIKING: 12,
  };
  const climbPenaltyMinPer100m = activity.includes("RUNNING") ? 6 : 4.5;
  return Math.round((distanceKm / (speeds[activity] ?? 15)) * 60 + (gainM / 100) * climbPenaltyMinPer100m);
}

export function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

export async function uniqueSlug(name: string) {
  const base = slugify(name) || "route";
  let slug = base;
  for (let i = 2; await prisma.route.findUnique({ where: { slug }, select: { id: true } }); i++) slug = `${base}-${i}`;
  return slug;
}

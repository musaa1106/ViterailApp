import { Router } from "express";
import type { ReportTarget } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { badRequest, conflict, notFound } from "../lib/errors";
import { ah, pageQuery, pageResult, paginate, param, parse } from "../lib/http";
import { me, requireAuth, requireRole } from "../middleware/auth";
import { logModeration, notify } from "../services/notify";
import { userCard } from "../services/routePresenter";

const Target = z.enum(["ROUTE", "PHOTO", "REVIEW", "COMMENT", "THREAD", "POST", "MESSAGE", "USER"]);

/** Who authored a reported item, plus a short label for the queue. */
async function describeTarget(type: ReportTarget, id: string): Promise<{ authorId: string | null; label: string; context?: string } | null> {
  switch (type) {
    case "ROUTE": {
      const r = await prisma.route.findUnique({ where: { id }, select: { authorId: true, name: true } });
      return r && { authorId: r.authorId, label: r.name };
    }
    case "PHOTO": {
      const p = await prisma.routePhoto.findUnique({ where: { id }, select: { uploaderId: true, route: { select: { name: true } } } });
      return p && { authorId: p.uploaderId, label: `Photo on ${p.route.name}` };
    }
    case "REVIEW": {
      const r = await prisma.review.findUnique({ where: { id }, select: { userId: true, route: { select: { name: true } } } });
      return r && { authorId: r.userId, label: `Review on ${r.route.name}` };
    }
    case "COMMENT": {
      const c = await prisma.routeComment.findUnique({ where: { id }, select: { userId: true, body: true, route: { select: { name: true } } } });
      return c && { authorId: c.userId, label: `Comment on ${c.route.name}`, context: c.body };
    }
    case "THREAD": {
      const t = await prisma.thread.findUnique({ where: { id }, select: { authorId: true, title: true } });
      return t && { authorId: t.authorId, label: `Thread “${t.title}”` };
    }
    case "POST": {
      const p = await prisma.post.findUnique({ where: { id }, select: { authorId: true, body: true, thread: { select: { title: true } } } });
      return p && { authorId: p.authorId, label: `Reply in “${p.thread.title}”`, context: p.body };
    }
    case "MESSAGE": {
      const m = await prisma.message.findUnique({
        where: { id },
        select: { senderId: true, body: true, conversation: { select: { name: true, type: true } } },
      });
      return m && { authorId: m.senderId, label: `Message in ${m.conversation.name ?? "a direct message"}`, context: m.body };
    }
    case "USER": {
      const u = await prisma.user.findUnique({ where: { id }, select: { id: true, handle: true } });
      return u && { authorId: u.id, label: `@${u.handle}` };
    }
  }
}

async function removeTarget(type: ReportTarget, id: string) {
  const now = new Date();
  switch (type) {
    case "ROUTE":
      return prisma.route.update({ where: { id }, data: { status: "REJECTED", rejectionReason: "Removed by a moderator after reports" } });
    case "PHOTO":
      return prisma.routePhoto.update({ where: { id }, data: { status: "REJECTED" } });
    case "REVIEW":
      return prisma.review.delete({ where: { id } });
    case "COMMENT":
      return prisma.routeComment.update({ where: { id }, data: { removedAt: now } });
    case "THREAD":
      return prisma.thread.update({ where: { id }, data: { removedAt: now } });
    case "POST":
      return prisma.post.update({ where: { id }, data: { removedAt: now } });
    case "MESSAGE":
      return prisma.message.update({ where: { id }, data: { removedAt: now } });
    case "USER":
      throw badRequest("Users can't be removed — raise an escalation to suspend the account");
  }
}

// ───────────── POST /api/reports — any member flags content
export const reportsRouter = Router();
reportsRouter.post(
  "/",
  requireAuth,
  ah(async (req, res) => {
    const body = parse(
      z.object({
        targetType: Target,
        targetId: z.string(),
        reason: z.enum(["SPAM", "INACCURATE", "HARASSMENT", "UNSAFE", "OTHER"]),
        details: z.string().max(1000).optional(),
      }),
      req.body,
    );
    if (!(await describeTarget(body.targetType, body.targetId))) throw notFound("Reported item");
    const existing = await prisma.contentReport.findFirst({
      where: { reporterId: me(req).id, targetType: body.targetType, targetId: body.targetId, status: "OPEN" },
    });
    if (existing) throw conflict("You've already reported this — a moderator will take a look");
    const report = await prisma.contentReport.create({ data: { ...body, reporterId: me(req).id } });
    res.status(201).json({ id: report.id, message: "Thanks — moderators will review this." });
  }),
);

// ───────────── Moderator API (/api/mod)
export const modRouter = Router();
modRouter.use(requireRole("MODERATOR"));

type Priority = "URGENT" | "HIGH" | "MEDIUM" | "LOW";
const PRIORITY_RANK: Record<Priority, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

interface QueueItem {
  kind: "REPORT" | "CONDITION" | "ROUTE" | "PHOTO";
  id: string;
  title: string;
  subtitle: string;
  priority: Priority;
  createdAt: Date;
  targetType?: string;
  targetId?: string;
  author?: { id: string; name: string; handle: string; avatarUrl: string | null } | null;
}

/** Unified review queue: reports (grouped by target), unverified hazards, pending routes and photos. */
async function buildQueue(): Promise<QueueItem[]> {
  const [reports, conditions, routes, photos] = await Promise.all([
    prisma.contentReport.findMany({ where: { status: "OPEN" }, orderBy: { createdAt: "asc" } }),
    prisma.conditionReport.findMany({
      where: { status: "ACTIVE", verifiedAt: null, severity: { in: ["HIGH", "URGENT"] } },
      include: { route: { select: { name: true } }, _count: { select: { confirmations: true } }, user: userCard },
    }),
    prisma.route.findMany({ where: { status: "PENDING" }, omit: { path: true, directions: true }, include: { author: userCard } }),
    prisma.routePhoto.findMany({
      where: { status: "PENDING", route: { status: "APPROVED" } },
      include: { route: { select: { name: true } }, uploader: userCard },
    }),
  ]);

  const items: QueueItem[] = [];

  const groups = new Map<string, typeof reports>();
  for (const r of reports) {
    const key = `${r.targetType}:${r.targetId}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  for (const group of groups.values()) {
    const first = group[0];
    const target = await describeTarget(first.targetType, first.targetId);
    const reasons = [...new Set(group.map((g) => g.reason))];
    const serious = reasons.some((r) => r === "HARASSMENT" || r === "UNSAFE");
    const author = target?.authorId ? await prisma.user.findUnique({ where: { id: target.authorId }, ...userCard }) : null;
    items.push({
      kind: "REPORT",
      id: first.id,
      targetType: first.targetType,
      targetId: first.targetId,
      title: target?.label ?? "Deleted item",
      subtitle: `${reasons.map((r) => r[0] + r.slice(1).toLowerCase()).join(", ")} · ${group.length} report${group.length > 1 ? "s" : ""}`,
      priority: serious && group.length >= 2 ? "HIGH" : serious || group.length >= 3 ? "MEDIUM" : "LOW",
      createdAt: first.createdAt,
      author,
    });
  }
  for (const c of conditions) {
    items.push({
      kind: "CONDITION",
      id: c.id,
      title: `${c.title}, ${c.route.name}`,
      subtitle: `Condition report · ${c._count.confirmations + 1} confirmation${c._count.confirmations ? "s" : ""}`,
      priority: c.severity === "URGENT" ? "URGENT" : "HIGH",
      createdAt: c.createdAt,
      author: c.user,
    });
  }
  for (const r of routes) {
    const via = r.source === "DRAWN" ? "Drawn" : r.source;
    items.push({
      kind: "ROUTE",
      id: r.id,
      title: r.name,
      subtitle: `New route · ${via} · ${r.author.name}`,
      priority: "MEDIUM",
      createdAt: r.createdAt,
      author: r.author,
    });
  }
  const photoGroups = new Map<string, typeof photos>();
  for (const p of photos) {
    const key = `${p.routeId}:${p.uploaderId}`;
    photoGroups.set(key, [...(photoGroups.get(key) ?? []), p]);
  }
  for (const g of photoGroups.values()) {
    items.push({
      kind: "PHOTO",
      id: g[0].id,
      targetId: g[0].routeId,
      title: `${g.length} photo${g.length > 1 ? "s" : ""} · ${g[0].route.name}`,
      subtitle: `Photo upload · ${g[0].uploader.name}`,
      priority: "LOW",
      createdAt: g[0].createdAt,
      author: g[0].uploader,
    });
  }
  return items.sort(
    (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.createdAt.getTime() - b.createdAt.getTime(),
  );
}

// GET /api/mod/queue?kind=&limit=
modRouter.get(
  "/queue",
  ah(async (req, res) => {
    const q = parse(
      z.object({ kind: z.enum(["REPORT", "CONDITION", "ROUTE", "PHOTO"]).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) }),
      req.query,
    );
    const all = (await buildQueue()).filter((i) => !q.kind || i.kind === q.kind);
    res.json({ total: all.length, items: all.slice(0, q.limit) });
  }),
);

// GET /api/mod/routes/:id — Route review detail (13)
modRouter.get(
  "/routes/:id",
  ah(async (req, res) => {
    const route = await prisma.route.findUnique({
      where: { id: param(req, "id") },
      include: { author: userCard, photos: { orderBy: { createdAt: "asc" } } },
    });
    if (!route) throw notFound("Route");
    const priorSubmissions = await prisma.route.count({ where: { authorId: route.authorId, id: { not: route.id } } });
    res.json({ ...route, firstSubmission: priorSubmissions === 0 });
  }),
);

modRouter.post(
  "/routes/:id/approve",
  ah(async (req, res) => {
    const { approvePhotos } = parse(z.object({ approvePhotos: z.boolean().default(true) }), req.body ?? {});
    const route = await prisma.route.findUnique({ where: { id: param(req, "id") } });
    if (!route) throw notFound("Route");
    if (route.status !== "PENDING") throw conflict(`Route is ${route.status.toLowerCase()}`);
    const now = new Date();
    const updated = await prisma.route.update({
      where: { id: route.id },
      data: { status: "APPROVED", reviewedAt: now, reviewedById: me(req).id, publishedAt: now, rejectionReason: null },
    });
    if (approvePhotos) {
      await prisma.routePhoto.updateMany({ where: { routeId: route.id, status: "PENDING", uploaderId: route.authorId }, data: { status: "APPROVED" } });
      const cover = await prisma.routePhoto.findFirst({ where: { routeId: route.id, status: "APPROVED" }, orderBy: { createdAt: "asc" } });
      if (cover && !route.coverPhotoUrl) await prisma.route.update({ where: { id: route.id }, data: { coverPhotoUrl: cover.url } });
    }
    await logModeration(me(req).id, "APPROVE_ROUTE", { type: "ROUTE", id: route.id }, `approved route ${route.name}`);
    await notify(route.authorId, {
      type: "ROUTE_APPROVED",
      title: `${route.name} was approved`,
      body: "Your route is now live for everyone to explore.",
      link: `/routes/${route.slug}`,
    });
    res.json(updated);
  }),
);

// "Reject this route? The contributor will see your reason in My Contributions and can resubmit."
modRouter.post(
  "/routes/:id/reject",
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(10, "Give the contributor a clear reason").max(1000) }), req.body);
    const route = await prisma.route.findUnique({ where: { id: param(req, "id") } });
    if (!route) throw notFound("Route");
    if (route.status !== "PENDING") throw conflict(`Route is ${route.status.toLowerCase()}`);
    const updated = await prisma.route.update({
      where: { id: route.id },
      data: { status: "REJECTED", rejectionReason: reason, reviewedAt: new Date(), reviewedById: me(req).id },
    });
    await logModeration(me(req).id, "REJECT_ROUTE", { type: "ROUTE", id: route.id }, `rejected route ${route.name} — ${reason}`);
    await notify(route.authorId, { type: "ROUTE_REJECTED", title: `${route.name} needs changes`, body: reason, link: `/me/contributions` });
    res.json(updated);
  }),
);

modRouter.post(
  "/photos/:id/:decision(approve|reject)",
  ah(async (req, res) => {
    const photo = await prisma.routePhoto.findUnique({ where: { id: param(req, "id") }, include: { route: true } });
    if (!photo) throw notFound("Photo");
    const approve = param(req, "decision") === "approve";
    // Decide on the whole batch this uploader sent for this route.
    const result = await prisma.routePhoto.updateMany({
      where: { routeId: photo.routeId, uploaderId: photo.uploaderId, status: "PENDING" },
      data: { status: approve ? "APPROVED" : "REJECTED" },
    });
    if (approve && !photo.route.coverPhotoUrl) {
      await prisma.route.update({ where: { id: photo.routeId }, data: { coverPhotoUrl: photo.url } });
    }
    await logModeration(
      me(req).id,
      approve ? "APPROVE_PHOTOS" : "REJECT_PHOTOS",
      { type: "PHOTO", id: photo.id },
      `${approve ? "approved" : "rejected"} ${result.count} photo(s) on ${photo.route.name}`,
    );
    res.json({ updated: result.count });
  }),
);

// Resolve every open report on a target at once.
modRouter.post(
  "/reports/:id/resolve",
  ah(async (req, res) => {
    const body = parse(
      z.object({ action: z.enum(["DISMISS", "REMOVE_CONTENT", "WARN_USER"]), note: z.string().max(1000).optional() }),
      req.body,
    );
    const report = await prisma.contentReport.findUnique({ where: { id: param(req, "id") } });
    if (!report) throw notFound("Report");
    const target = await describeTarget(report.targetType, report.targetId);
    if (body.action === "REMOVE_CONTENT") await removeTarget(report.targetType, report.targetId);
    if (body.action === "WARN_USER" && target?.authorId) {
      await notify(target.authorId, {
        type: "MODERATOR_WARNING",
        title: "A moderator reviewed your content",
        body: body.note ?? "Please keep posts in line with the community guidelines.",
      });
    }
    const result = await prisma.contentReport.updateMany({
      where: { targetType: report.targetType, targetId: report.targetId, status: "OPEN" },
      data: {
        status: body.action === "DISMISS" ? "DISMISSED" : "RESOLVED",
        resolution: [body.action, body.note].filter(Boolean).join(": "),
        resolvedById: me(req).id,
        resolvedAt: new Date(),
      },
    });
    const verbs = { DISMISS: "dismissed reports on", REMOVE_CONTENT: "removed", WARN_USER: "warned the author of" };
    await logModeration(me(req).id, body.action, { type: report.targetType, id: report.targetId }, `${verbs[body.action]} ${target?.label ?? "an item"}`);
    res.json({ resolved: result.count });
  }),
);

// "Verify now" on a hazard → banner goes live; or clear it.
modRouter.post(
  "/conditions/:id/verify",
  ah(async (req, res) => {
    const c = await prisma.conditionReport.findUnique({ where: { id: param(req, "id") }, include: { route: { select: { name: true } } } });
    if (!c) throw notFound("Condition report");
    const updated = await prisma.conditionReport.update({
      where: { id: c.id },
      data: { verifiedAt: new Date(), verifiedById: me(req).id, bannerLive: true },
    });
    await logModeration(me(req).id, "VERIFY_CONDITION", { type: "CONDITION", id: c.id }, `verified ${c.title} on ${c.route.name}`);
    res.json(updated);
  }),
);

modRouter.patch(
  "/conditions/:id",
  ah(async (req, res) => {
    const body = parse(
      z.object({
        bannerLive: z.boolean().optional(),
        severity: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
        expiresAt: z.coerce.date().optional(),
      }),
      req.body,
    );
    res.json(await prisma.conditionReport.update({ where: { id: param(req, "id") }, data: body }));
  }),
);

// Warn a user directly ("Dimas A. warned user @fastrider99 — repeated spam")
modRouter.post(
  "/users/:id/warn",
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(500) }), req.body);
    const user = await prisma.user.findUnique({ where: { id: param(req, "id") } });
    if (!user) throw notFound("User");
    await notify(user.id, { type: "MODERATOR_WARNING", title: "Warning from a moderator", body: reason });
    await logModeration(me(req).id, "WARN_USER", { type: "USER", id: user.id }, `warned user @${user.handle} — ${reason}`);
    res.json({ ok: true });
  }),
);

// Suspensions need an admin: "account suspension needs admin approval"
modRouter.post(
  "/escalations",
  ah(async (req, res) => {
    const body = parse(z.object({ targetUserId: z.string(), reason: z.string().trim().min(10).max(1000) }), req.body);
    const target = await prisma.user.findUnique({ where: { id: body.targetUserId } });
    if (!target) throw notFound("User");
    const esc = await prisma.escalation.create({ data: { ...body, raisedById: me(req).id } });
    await logModeration(me(req).id, "ESCALATE", { type: "USER", id: target.id }, `escalated @${target.handle} for suspension`);
    res.status(201).json(esc);
  }),
);

modRouter.get(
  "/log",
  ah(async (req, res) => {
    const q = parse(pageQuery, req.query);
    const rows = await prisma.moderationLog.findMany({ orderBy: { createdAt: "desc" }, include: { actor: userCard }, ...paginate(q) });
    res.json(pageResult(rows, q.limit));
  }),
);

// Start a shift ("On shift · Until 18:00")
modRouter.post(
  "/shifts",
  ah(async (req, res) => {
    const { endsAt } = parse(z.object({ endsAt: z.coerce.date() }), req.body);
    if (endsAt.getTime() <= Date.now()) throw badRequest("Shift must end in the future");
    res.status(201).json(await prisma.moderatorShift.create({ data: { userId: me(req).id, startsAt: new Date(), endsAt } }));
  }),
);

const RESPONSE_TARGETS = { urgentSafetyMin: 30, reportsHours: 4, routesAndPhotosHours: 48 };

// GET /api/mod/dashboard — Moderator Dashboard (14)
modRouter.get(
  "/dashboard",
  ah(async (req, res) => {
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 86_400_000);
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
    const twoWeeksAgo = new Date(now.getTime() - 14 * 86_400_000);
    const monthAgo = new Date(now.getTime() - 30 * 86_400_000);
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);

    const queue = await buildQueue();
    const [
      pendingRoutes,
      openReports,
      activeSafety,
      resolvedThisWeek,
      resolvedLastWeek,
      recentlyHandled,
      activeMembers,
      activeMembersPrev,
      newMembers,
      newMembersPrev,
      postsThisWeek,
      postsLastWeek,
      reportsThisWeek,
      reports30d,
      log,
      shifts,
      escalations,
    ] = await Promise.all([
      prisma.route.findMany({ where: { status: "PENDING" }, select: { source: true } }),
      prisma.contentReport.findMany({ where: { status: "OPEN" }, select: { reason: true, targetType: true, targetId: true } }),
      prisma.conditionReport.findMany({
        where: { status: "ACTIVE", severity: { in: ["URGENT", "HIGH", "MEDIUM", "LOW"] } },
        include: { route: { select: { id: true, name: true } }, _count: { select: { confirmations: true } } },
        orderBy: { createdAt: "desc" },
      }),
      prisma.contentReport.count({ where: { status: { in: ["RESOLVED", "DISMISSED"] }, resolvedAt: { gte: weekAgo } } }),
      prisma.contentReport.count({ where: { status: { in: ["RESOLVED", "DISMISSED"] }, resolvedAt: { gte: twoWeeksAgo, lt: weekAgo } } }),
      prisma.contentReport.findMany({ where: { resolvedAt: { gte: weekAgo } }, select: { createdAt: true, resolvedAt: true } }),
      prisma.user.count({ where: { OR: [{ sessions: { some: { startedAt: { gte: weekAgo } } } }, { posts: { some: { createdAt: { gte: weekAgo } } } }, { messages: { some: { createdAt: { gte: weekAgo } } } }] } }),
      prisma.user.count({ where: { OR: [{ sessions: { some: { startedAt: { gte: twoWeeksAgo, lt: weekAgo } } } }, { posts: { some: { createdAt: { gte: twoWeeksAgo, lt: weekAgo } } } }] } }),
      prisma.user.count({ where: { createdAt: { gte: weekAgo } } }),
      prisma.user.count({ where: { createdAt: { gte: twoWeeksAgo, lt: weekAgo } } }),
      // "Posts" = all community content: forum threads + replies, route comments and chat messages.
      Promise.all([
        prisma.post.count({ where: { createdAt: { gte: weekAgo } } }),
        prisma.thread.count({ where: { createdAt: { gte: weekAgo } } }),
        prisma.routeComment.count({ where: { createdAt: { gte: weekAgo } } }),
        prisma.message.count({ where: { createdAt: { gte: weekAgo } } }),
      ]).then((c) => c.reduce((a, b) => a + b, 0)),
      prisma.post.count({ where: { createdAt: { gte: twoWeeksAgo, lt: weekAgo } } }),
      prisma.contentReport.findMany({ where: { createdAt: { gte: weekAgo } }, select: { createdAt: true, resolvedAt: true } }),
      prisma.contentReport.findMany({ where: { createdAt: { gte: monthAgo } }, select: { reason: true, createdAt: true, resolvedAt: true } }),
      prisma.moderationLog.findMany({ orderBy: { createdAt: "desc" }, take: 8, include: { actor: userCard } }),
      prisma.moderatorShift.findMany({ where: { startsAt: { lte: now }, endsAt: { gte: now } }, include: { user: userCard } }),
      prisma.escalation.findMany({ where: { status: "PENDING" }, include: { targetUser: userCard, raisedBy: userCard } }),
    ]);

    const pct = (a: number, b: number) => (b === 0 ? null : Math.round(((a - b) / b) * 100));
    const responseMs = recentlyHandled.map((r) => r.resolvedAt!.getTime() - r.createdAt.getTime());
    const avgResponseMin = responseMs.length ? Math.round(responseMs.reduce((a, b) => a + b, 0) / responseMs.length / 60_000) : null;

    // Reports vs resolved, last 7 days
    const days = Array.from({ length: 7 }, (_, i) => {
      const start = new Date(todayStart.getTime() - (6 - i) * 86_400_000);
      const end = new Date(start.getTime() + 86_400_000);
      const inDay = (d: Date | null) => !!d && d >= start && d < end;
      return {
        date: start.toISOString().slice(0, 10),
        day: start.toLocaleDateString("en-US", { weekday: "short" }),
        reported: reportsThisWeek.filter((r) => inDay(r.createdAt)).length,
        resolved: recentlyHandled.filter((r) => inDay(r.resolvedAt)).length,
      };
    });

    const reasonCounts = new Map<string, number>();
    for (const r of reports30d) reasonCounts.set(r.reason, (reasonCounts.get(r.reason) ?? 0) + 1);
    const resolvedIn24h = reports30d.filter((r) => r.resolvedAt && r.resolvedAt.getTime() - r.createdAt.getTime() <= 86_400_000).length;

    const reportsPer1k = postsThisWeek ? +((reportsThisWeek.length / postsThisWeek) * 1000).toFixed(1) : 0;
    const resolutionRate = reports30d.length ? resolvedIn24h / reports30d.length : 1;
    // Health: start at 100, subtract for report density (capped), slow resolution and open urgent issues.
    const urgentOpen = queue.filter((q) => q.priority === "URGENT").length;
    const healthScore = Math.max(
      0,
      Math.min(100, Math.round(100 - Math.min(40, reportsPer1k * 2) - (1 - resolutionRate) * 30 - Math.min(15, urgentOpen * 3))),
    );

    const reviewedToday = await prisma.moderationLog.groupBy({
      by: ["actorId"],
      where: { createdAt: { gte: todayStart }, actorId: { not: null } },
      _count: { _all: true },
    });
    const myShift = shifts.find((s) => s.userId === me(req).id);

    res.json({
      me: {
        onShift: !!myShift,
        shiftEndsAt: myShift?.endsAt ?? null,
        reviewedToday: reviewedToday.find((r) => r.actorId === me(req).id)?._count._all ?? 0,
      },
      moderatorsOnShift: shifts.length,
      escalationsWaiting: escalations.length,
      urgent: queue.filter((q) => q.priority === "URGENT").slice(0, 3),
      cards: {
        pendingRoutes: {
          count: pendingRoutes.length,
          drawn: pendingRoutes.filter((r) => r.source === "DRAWN").length,
          gpx: pendingRoutes.filter((r) => r.source === "GPX").length,
        },
        openReports: {
          count: new Set(openReports.map((r) => `${r.targetType}:${r.targetId}`)).size,
          highPriority: queue.filter((q) => q.kind === "REPORT" && (q.priority === "HIGH" || q.priority === "URGENT")).length,
        },
        activeSafetyIssues: {
          count: activeSafety.length,
          urgent: activeSafety.filter((s) => s.severity === "URGENT").length,
          bannersLive: activeSafety.filter((s) => s.bannerLive).length,
        },
        avgResponseMin,
        responseTargetMin: RESPONSE_TARGETS.reportsHours * 60,
        resolvedThisWeek,
        resolvedChangePct: pct(resolvedThisWeek, resolvedLastWeek),
      },
      queue: { total: queue.length, items: queue.slice(0, 6) },
      safetyMap: activeSafety.slice(0, 10).map(({ _count, ...s }) => ({ ...s, confirmations: _count.confirmations + 1 })),
      communityHealth: {
        score: healthScore,
        label: healthScore >= 80 ? "Good" : healthScore >= 60 ? "Fair" : "Needs attention",
        activeMembers,
        activeMembersChangePct: pct(activeMembers, activeMembersPrev),
        newMembers,
        newMembersChange: newMembers - newMembersPrev,
        postsThisWeek,
        postsChangePct: pct(postsThisWeek, postsLastWeek),
        reportsPer1kPosts: reportsPer1k,
        reportsVsResolved: days,
      },
      reportsByReason: {
        total: reports30d.length,
        resolvedWithin24hPct: reports30d.length ? Math.round(resolutionRate * 100) : null,
        items: [...reasonCounts.entries()]
          .map(([reason, count]) => ({ reason, count, pct: Math.round((count / reports30d.length) * 100) }))
          .sort((a, b) => b.count - a.count),
      },
      activityLog: log,
      team: shifts.map((s) => ({
        user: s.user,
        endsAt: s.endsAt,
        reviewedToday: reviewedToday.find((r) => r.actorId === s.userId)?._count._all ?? 0,
      })),
      escalations,
      responseTargets: RESPONSE_TARGETS,
    });
  }),
);

// ───────────── Admin API (/api/admin)
export const adminRouter = Router();
adminRouter.use(requireRole("ADMIN"));

adminRouter.get(
  "/escalations",
  ah(async (_req, res) => {
    res.json({
      items: await prisma.escalation.findMany({
        orderBy: { createdAt: "desc" },
        include: { targetUser: userCard, raisedBy: userCard, decidedBy: userCard },
      }),
    });
  }),
);

adminRouter.post(
  "/escalations/:id/decide",
  ah(async (req, res) => {
    const { approve } = parse(z.object({ approve: z.boolean() }), req.body);
    const esc = await prisma.escalation.findUnique({ where: { id: param(req, "id") }, include: { targetUser: true } });
    if (!esc) throw notFound("Escalation");
    if (esc.status !== "PENDING") throw conflict("Already decided");
    const updated = await prisma.escalation.update({
      where: { id: esc.id },
      data: { status: approve ? "APPROVED" : "DENIED", decidedById: me(req).id, decidedAt: new Date() },
    });
    if (approve) await prisma.user.update({ where: { id: esc.targetUserId }, data: { status: "SUSPENDED" } });
    await logModeration(
      me(req).id,
      approve ? "SUSPEND_USER" : "DENY_ESCALATION",
      { type: "USER", id: esc.targetUserId },
      approve ? `suspended @${esc.targetUser.handle}` : `declined suspension of @${esc.targetUser.handle}`,
    );
    res.json(updated);
  }),
);

adminRouter.patch(
  "/users/:id",
  ah(async (req, res) => {
    const body = parse(
      z.object({ role: z.enum(["MEMBER", "MODERATOR", "ADMIN"]).optional(), status: z.enum(["ACTIVE", "SUSPENDED"]).optional() }),
      req.body,
    );
    if (param(req, "id") === me(req).id) throw badRequest("You can't change your own role or status");
    const user = await prisma.user.update({
      where: { id: param(req, "id") },
      data: body,
      select: { id: true, handle: true, role: true, status: true },
    });
    await logModeration(me(req).id, "UPDATE_USER", { type: "USER", id: user.id }, `set @${user.handle} to ${user.role}/${user.status}`);
    res.json(user);
  }),
);

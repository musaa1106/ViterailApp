import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { ah, parse } from "../lib/http";
import { isModerator, me, requireAuth } from "../middleware/auth";
import { activeConditionsInclude, presentRouteCards, userCard } from "../services/routePresenter";
import { getConditions, REGENCIES } from "../services/weather";
import { weeklyActivity } from "./users";

const router = Router();

// GET /api/landing — public landing page (01): stats, popular routes, recent community activity
router.get(
  "/landing",
  ah(async (_req, res) => {
    const [routeCount, regencies, poiCount, liveReports, popular, recentConditions, recentComments, upcoming] = await Promise.all([
      prisma.route.count({ where: { status: "APPROVED" } }),
      prisma.route.findMany({ where: { status: "APPROVED" }, distinct: ["regency"], select: { regency: true } }),
      prisma.pointOfInterest.count({ where: { route: { status: "APPROVED" } } }),
      prisma.conditionReport.count({ where: { status: "ACTIVE" } }),
      prisma.route.findMany({
        where: { status: "APPROVED" },
        orderBy: [{ viewCount: "desc" }],
        take: 6,
        include: activeConditionsInclude,
      }),
      prisma.conditionReport.findMany({
        where: { status: "ACTIVE" },
        orderBy: { createdAt: "desc" },
        take: 5,
        include: { user: userCard, route: { select: { id: true, name: true, slug: true } } },
      }),
      prisma.routeComment.findMany({
        where: { removedAt: null },
        orderBy: { createdAt: "desc" },
        take: 5,
        include: { user: userCard, route: { select: { id: true, name: true, slug: true } } },
      }),
      prisma.meetup.findMany({ where: { startsAt: { gte: new Date() } }, orderBy: { startsAt: "asc" }, take: 3, include: { _count: { select: { attendees: true } } } }),
    ]);
    const activity = [
      ...recentConditions.map((c) => ({ kind: "condition" as const, id: c.id, at: c.createdAt, user: c.user, route: c.route, text: c.title, severity: c.severity })),
      ...recentComments.map((c) => ({ kind: "comment" as const, id: c.id, at: c.createdAt, user: c.user, route: c.route, text: c.body })),
    ]
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, 6);
    res.json({
      stats: { routes: routeCount, regencies: regencies.length, pointsOfInterest: poiCount, liveReports },
      popular: await presentRouteCards(popular, { includePreviewPath: true }),
      recentActivity: activity,
      upcomingMeetups: upcoming.map(({ _count, ...m }) => ({ ...m, goingCount: _count.attendees })),
    });
  }),
);

// GET /api/weather?regency=Sleman — conditions + best time + sunrise/sunset
router.get(
  "/weather",
  ah(async (req, res) => {
    const { regency } = parse(z.object({ regency: z.enum(Object.keys(REGENCIES) as [string, ...string[]]).default("Sleman") }), req.query);
    res.json(await getConditions(regency));
  }),
);

// GET /api/home — signed-in home (01b / 01c)
router.get(
  "/home",
  requireAuth,
  ah(async (req, res) => {
    const userId = me(req).id;
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { name: true, regency: true, activities: true, role: true },
    });
    const regency = user.regency ?? "Sleman";
    const activities = user.activities ? user.activities.split(",") : [];
    const weekAgo = new Date(Date.now() - 7 * 86_400_000);

    const [
      weather,
      week,
      recentViews,
      newNearby,
      trending,
      nextMeetup,
      conversations,
      savedAlerts,
      myContributions,
      ridden,
    ] = await Promise.all([
      getConditions(regency),
      weeklyActivity(userId),
      prisma.routeView.findMany({
        where: { userId, route: { status: "APPROVED" } },
        orderBy: { viewedAt: "desc" },
        take: 4,
        include: { route: { include: activeConditionsInclude } },
      }),
      prisma.route.findMany({
        where: { status: "APPROVED", regency, publishedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
        orderBy: { publishedAt: "desc" },
        take: 4,
        include: activeConditionsInclude,
      }),
      prisma.thread.findMany({
        where: { removedAt: null, lastActivityAt: { gte: weekAgo } },
        orderBy: [{ replyCount: "desc" }, { lastActivityAt: "desc" }],
        take: 3,
        include: { author: userCard, channel: { select: { slug: true, name: true } } },
      }),
      prisma.meetup.findFirst({
        where: { startsAt: { gte: new Date() }, attendees: { some: { userId } } },
        orderBy: { startsAt: "asc" },
        include: {
          route: { select: { id: true, name: true, slug: true } },
          attendees: { take: 4, include: { user: userCard } },
          _count: { select: { attendees: true } },
        },
      }),
      prisma.conversationMember.findMany({
        where: { userId },
        include: { conversation: { select: { id: true, type: true, name: true, lastMessageAt: true } } },
        orderBy: { conversation: { lastMessageAt: "desc" } },
        take: 5,
      }),
      prisma.conditionReport.findMany({
        where: { status: "ACTIVE", route: { savedBy: { some: { userId } } } },
        orderBy: { createdAt: "desc" },
        take: 5,
        include: { route: { select: { id: true, name: true, slug: true } }, _count: { select: { confirmations: true } } },
      }),
      prisma.route.findMany({
        where: { authorId: userId },
        orderBy: { updatedAt: "desc" },
        take: 3,
        select: { id: true, name: true, slug: true, status: true, createdAt: true, reviewedAt: true, rejectionReason: true, viewCount: true },
      }),
      prisma.activitySession.findMany({ where: { userId, routeId: { not: null } }, select: { routeId: true }, distinct: ["routeId"] }),
    ]);

    const riddenIds = ridden.map((r) => r.routeId!);
    const recommended = await prisma.route.findMany({
      where: {
        status: "APPROVED",
        id: { notIn: riddenIds },
        ...(activities.length && { activityType: { in: activities as never } }),
      },
      orderBy: { viewCount: "desc" },
      take: 4,
      include: activeConditionsInclude,
    });
    const lastRidden = riddenIds.length
      ? await prisma.activitySession.findFirst({
          where: { userId, routeId: { not: null } },
          orderBy: { startedAt: "desc" },
          select: { route: { select: { name: true } } },
        })
      : null;

    const unreadByConvo = await Promise.all(
      conversations.map(async (m) => ({
        ...m.conversation,
        unread: await prisma.message.count({
          where: { conversationId: m.conversationId, createdAt: { gt: m.lastReadAt }, senderId: { not: userId }, removedAt: null },
        }),
      })),
    );

    let moderation = null;
    if (isModerator(req.user)) {
      const now = new Date();
      const [shift, pendingRoutes, openReports, urgentSafety, escalations] = await Promise.all([
        prisma.moderatorShift.findFirst({ where: { userId, startsAt: { lte: now }, endsAt: { gte: now } } }),
        prisma.route.count({ where: { status: "PENDING" } }),
        prisma.contentReport.groupBy({ by: ["targetType", "targetId"], where: { status: "OPEN" } }),
        prisma.conditionReport.count({ where: { status: "ACTIVE", severity: "URGENT", verifiedAt: null } }),
        prisma.escalation.count({ where: { status: "PENDING" } }),
      ]);
      moderation = {
        onDuty: !!shift,
        shiftEndsAt: shift?.endsAt ?? null,
        queueCount: pendingRoutes + openReports.length + urgentSafety,
        urgentSafetyIssues: urgentSafety,
        escalations,
      };
    }

    const cards = async (routes: Parameters<typeof presentRouteCards>[0]) => presentRouteCards(routes, { userId });
    res.json({
      greeting: { firstName: user.name.split(" ")[0], regency },
      weather,
      recentlyViewed: await cards(recentViews.map((v) => v.route)),
      newNearYou: await cards(newNearby),
      trendingThreads: trending,
      week,
      nextGroupRide: nextMeetup && {
        ...nextMeetup,
        attendees: undefined,
        attendeesPreview: nextMeetup.attendees.map((a) => a.user),
        goingCount: nextMeetup._count.attendees,
        _count: undefined,
      },
      conversations: { items: unreadByConvo, unreadTotal: unreadByConvo.reduce((a, c) => a + c.unread, 0) },
      savedRouteAlerts: savedAlerts.map(({ _count, ...c }) => ({ ...c, confirmations: _count.confirmations + 1 })),
      contributions: myContributions,
      recommended: {
        reason: lastRidden?.route ? `Because you ride ${lastRidden.route.name}${user.regency ? ` and train in ${user.regency}` : ""}` : null,
        items: await cards(recommended),
      },
      moderation,
    });
  }),
);

export default router;

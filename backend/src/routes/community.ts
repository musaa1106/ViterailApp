import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { conflict, forbidden, notFound } from "../lib/errors";
import { ah, pageQuery, pageResult, paginate, param, parse } from "../lib/http";
import { isModerator, me, optionalAuth, requireAuth } from "../middleware/auth";
import { logModeration } from "../services/notify";
import { userCard } from "../services/routePresenter";

// ───────────────────────── Channels & threads ─────────────────────────
export const channelsRouter = Router();

// GET /api/channels — sidebar with counts of new threads in the last 7 days
channelsRouter.get(
  "/",
  ah(async (_req, res) => {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const channels = await prisma.channel.findMany({
      orderBy: { sortOrder: "asc" },
      include: {
        _count: { select: { threads: { where: { removedAt: null, lastActivityAt: { gte: since } } } } },
      },
    });
    res.json({
      items: channels.map(({ _count, ...c }) => ({ ...c, recentCount: _count.threads })),
    });
  }),
);

const threadListQuery = pageQuery.extend({ sort: z.enum(["recent", "new", "top"]).default("recent") });

channelsRouter.get(
  "/:slug/threads",
  ah(async (req, res) => {
    const q = parse(threadListQuery, req.query);
    const channel = await prisma.channel.findUnique({ where: { slug: param(req, "slug") } });
    if (!channel) throw notFound("Channel");
    const rows = await prisma.thread.findMany({
      where: { channelId: channel.id, removedAt: null },
      orderBy: [
        { pinned: "desc" },
        q.sort === "top" ? { replyCount: "desc" } : q.sort === "new" ? { createdAt: "desc" } : { lastActivityAt: "desc" },
      ],
      include: { author: userCard, route: { select: { id: true, name: true, slug: true } } },
      ...paginate(q),
    });
    res.json({ channel, ...pageResult(rows, q.limit) });
  }),
);

// POST /api/channels/:slug/threads — "Start a new thread"
channelsRouter.post(
  "/:slug/threads",
  requireAuth,
  ah(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().trim().min(4).max(140),
        body: z.string().trim().min(1).max(8000),
        affects: z.enum(["RUNNERS", "CYCLISTS", "BOTH"]).default("BOTH"),
        routeId: z.string().optional(),
      }),
      req.body,
    );
    const channel = await prisma.channel.findUnique({ where: { slug: param(req, "slug") } });
    if (!channel) throw notFound("Channel");
    const thread = await prisma.thread.create({
      data: { ...body, channelId: channel.id, authorId: me(req).id },
      include: { author: userCard },
    });
    res.status(201).json(thread);
  }),
);

export const threadsRouter = Router();

// GET /api/threads/trending — "Trending in the community"
threadsRouter.get(
  "/trending",
  ah(async (_req, res) => {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const rows = await prisma.thread.findMany({
      where: { removedAt: null, lastActivityAt: { gte: since } },
      orderBy: [{ replyCount: "desc" }, { lastActivityAt: "desc" }],
      take: 6,
      include: { author: userCard, channel: { select: { slug: true, name: true } } },
    });
    res.json({ items: rows });
  }),
);

threadsRouter.get(
  "/:id",
  optionalAuth,
  ah(async (req, res) => {
    const q = parse(pageQuery.extend({ limit: z.coerce.number().int().min(1).max(100).default(50) }), req.query);
    const thread = await prisma.thread.findUnique({
      where: { id: param(req, "id") },
      include: { author: userCard, channel: true, route: { select: { id: true, name: true, slug: true } } },
    });
    if (!thread || (thread.removedAt && !isModerator(req.user))) throw notFound("Thread");
    const posts = await prisma.post.findMany({
      where: { threadId: thread.id, ...(isModerator(req.user) ? {} : { removedAt: null }) },
      orderBy: { createdAt: "asc" },
      include: { author: userCard },
      ...paginate(q),
    });
    res.json({ thread, posts: pageResult(posts, q.limit) });
  }),
);

threadsRouter.post(
  "/:id/posts",
  requireAuth,
  ah(async (req, res) => {
    const { body } = parse(z.object({ body: z.string().trim().min(1).max(8000) }), req.body);
    const thread = await prisma.thread.findUnique({ where: { id: param(req, "id") } });
    if (!thread || thread.removedAt) throw notFound("Thread");
    if (thread.locked) throw conflict("This thread is locked");
    const [post] = await prisma.$transaction([
      prisma.post.create({ data: { threadId: thread.id, authorId: me(req).id, body }, include: { author: userCard } }),
      prisma.thread.update({ where: { id: thread.id }, data: { replyCount: { increment: 1 }, lastActivityAt: new Date() } }),
    ]);
    res.status(201).json(post);
  }),
);

// Moderator tools on threads
threadsRouter.patch(
  "/:id",
  requireAuth,
  ah(async (req, res) => {
    const body = parse(z.object({ pinned: z.boolean().optional(), locked: z.boolean().optional() }), req.body);
    if (!isModerator(req.user)) throw forbidden();
    const thread = await prisma.thread.update({ where: { id: param(req, "id") }, data: body });
    res.json(thread);
  }),
);

threadsRouter.delete(
  "/:id",
  requireAuth,
  ah(async (req, res) => {
    const thread = await prisma.thread.findUnique({ where: { id: param(req, "id") } });
    if (!thread) throw notFound("Thread");
    if (thread.authorId !== me(req).id && !isModerator(req.user)) throw forbidden();
    await prisma.thread.update({ where: { id: thread.id }, data: { removedAt: new Date() } });
    if (thread.authorId !== me(req).id) {
      await logModeration(me(req).id, "REMOVE_THREAD", { type: "THREAD", id: thread.id }, `removed thread “${thread.title}”`);
    }
    res.json({ ok: true });
  }),
);

export const postsRouter = Router();

postsRouter.delete(
  "/:id",
  requireAuth,
  ah(async (req, res) => {
    const post = await prisma.post.findUnique({ where: { id: param(req, "id") } });
    if (!post) throw notFound("Post");
    if (post.authorId !== me(req).id && !isModerator(req.user)) throw forbidden();
    await prisma.post.update({ where: { id: post.id }, data: { removedAt: new Date() } });
    if (post.authorId !== me(req).id) {
      await logModeration(me(req).id, "REMOVE_POST", { type: "POST", id: post.id }, "removed a forum post");
    }
    res.json({ ok: true });
  }),
);

// ───────────────────────── Meetups / group rides ─────────────────────────
export const meetupsRouter = Router();

const meetupInclude = {
  organizer: userCard,
  route: { select: { id: true, name: true, slug: true, distanceKm: true } },
  attendees: { take: 6, orderBy: { createdAt: "asc" as const }, include: { user: userCard } },
  _count: { select: { attendees: true } },
};

type MeetupRow = Awaited<ReturnType<typeof prisma.meetup.findMany<{ include: typeof meetupInclude }>>>[number];

async function presentMeetups(rows: MeetupRow[], userId?: string) {
  const mine = userId
    ? new Set(
        (
          await prisma.meetupAttendee.findMany({
            where: { userId, meetupId: { in: rows.map((r) => r.id) } },
            select: { meetupId: true },
          })
        ).map((a) => a.meetupId),
      )
    : new Set<string>();
  return rows.map(({ _count, attendees, ...m }) => ({
    ...m,
    goingCount: _count.attendees,
    attendeesPreview: attendees.map((a) => a.user),
    going: mine.has(m.id),
  }));
}

// GET /api/meetups — "Upcoming meetups"
meetupsRouter.get(
  "/",
  optionalAuth,
  ah(async (req, res) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(50).default(10), mine: z.coerce.boolean().default(false) }), req.query);
    const rows = await prisma.meetup.findMany({
      where: {
        startsAt: { gte: new Date() },
        ...(q.mine && req.user && { attendees: { some: { userId: req.user.id } } }),
      },
      orderBy: { startsAt: "asc" },
      take: q.limit,
      include: meetupInclude,
    });
    res.json({ items: await presentMeetups(rows, req.user?.id) });
  }),
);

meetupsRouter.get(
  "/:id",
  optionalAuth,
  ah(async (req, res) => {
    const m = await prisma.meetup.findUnique({ where: { id: param(req, "id") }, include: meetupInclude });
    if (!m) throw notFound("Meetup");
    res.json((await presentMeetups([m], req.user?.id))[0]);
  }),
);

// POST /api/meetups — creates the meetup and its group chat
meetupsRouter.post(
  "/",
  requireAuth,
  ah(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().trim().min(4).max(100),
        description: z.string().max(2000).default(""),
        activityType: z.enum(["RUNNING", "TRAIL_RUNNING", "ROAD_CYCLING", "GRAVEL_CYCLING", "MOUNTAIN_BIKING"]),
        startsAt: z.coerce.date().refine((d) => d.getTime() > Date.now(), "Meetup must be in the future"),
        meetingPoint: z.string().trim().min(2).max(120),
        distanceKm: z.number().positive().optional(),
        routeId: z.string().optional(),
      }),
      req.body,
    );
    const userId = me(req).id;
    const meetup = await prisma.$transaction(async (tx) => {
      const conversation = await tx.conversation.create({
        data: { type: "GROUP", name: body.title, members: { create: { userId } } },
      });
      return tx.meetup.create({
        data: { ...body, organizerId: userId, conversationId: conversation.id, attendees: { create: { userId } } },
        include: meetupInclude,
      });
    });
    res.status(201).json((await presentMeetups([meetup], userId))[0]);
  }),
);

// RSVP — "8 going · you're in" (also joins the group chat)
meetupsRouter.post(
  "/:id/rsvp",
  requireAuth,
  ah(async (req, res) => {
    const m = await prisma.meetup.findUnique({ where: { id: param(req, "id") } });
    if (!m) throw notFound("Meetup");
    const userId = me(req).id;
    await prisma.$transaction([
      prisma.meetupAttendee.upsert({
        where: { meetupId_userId: { meetupId: m.id, userId } },
        create: { meetupId: m.id, userId },
        update: {},
      }),
      ...(m.conversationId
        ? [
            prisma.conversationMember.upsert({
              where: { conversationId_userId: { conversationId: m.conversationId, userId } },
              create: { conversationId: m.conversationId, userId },
              update: {},
            }),
          ]
        : []),
    ]);
    res.json({ going: true, goingCount: await prisma.meetupAttendee.count({ where: { meetupId: m.id } }) });
  }),
);

meetupsRouter.delete(
  "/:id/rsvp",
  requireAuth,
  ah(async (req, res) => {
    const m = await prisma.meetup.findUnique({ where: { id: param(req, "id") } });
    if (!m) throw notFound("Meetup");
    const userId = me(req).id;
    if (m.organizerId === userId) throw conflict("Organizers can't leave their own meetup");
    await prisma.meetupAttendee.deleteMany({ where: { meetupId: m.id, userId } });
    if (m.conversationId) await prisma.conversationMember.deleteMany({ where: { conversationId: m.conversationId, userId } });
    res.json({ going: false, goingCount: await prisma.meetupAttendee.count({ where: { meetupId: m.id } }) });
  }),
);

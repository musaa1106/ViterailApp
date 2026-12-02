import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { badRequest, forbidden, notFound } from "../lib/errors";
import { ah, param, parse } from "../lib/http";
import { me, requireAuth } from "../middleware/auth";
import { publish, subscribe, subscribeRoute } from "../services/events";
import { notify } from "../services/notify";
import { userCard } from "../services/routePresenter";

export const conversationsRouter = Router();
conversationsRouter.use(requireAuth);

async function membership(conversationId: string, userId: string) {
  const m = await prisma.conversationMember.findUnique({
    where: { conversationId_userId: { conversationId, userId } },
    include: { conversation: { include: { meetup: true } } },
  });
  if (!m) throw notFound("Conversation");
  return m;
}

// GET /api/conversations — Messages sidebar (DMs + group chats) with unread counts
conversationsRouter.get(
  "/",
  ah(async (req, res) => {
    const { type } = parse(z.object({ type: z.enum(["DIRECT", "GROUP"]).optional() }), req.query);
    const userId = me(req).id;
    const memberships = await prisma.conversationMember.findMany({
      where: { userId, ...(type && { conversation: { type } }) },
      include: {
        conversation: {
          include: {
            members: { include: { user: userCard }, take: 10 },
            messages: { where: { removedAt: null }, orderBy: { createdAt: "desc" }, take: 1, include: { sender: userCard } },
            meetup: { select: { id: true, startsAt: true, meetingPoint: true, activityType: true } },
            _count: { select: { members: true } },
          },
        },
      },
      orderBy: { conversation: { lastMessageAt: "desc" } },
    });
    const items = await Promise.all(
      memberships.map(async (m) => {
        const c = m.conversation;
        const unread = await prisma.message.count({
          where: { conversationId: c.id, createdAt: { gt: m.lastReadAt }, senderId: { not: userId }, removedAt: null },
        });
        const other = c.type === "DIRECT" ? c.members.find((x) => x.userId !== userId)?.user : undefined;
        return {
          id: c.id,
          type: c.type,
          name: c.type === "DIRECT" ? (other?.name ?? "Direct message") : c.name,
          otherUser: other ?? null,
          memberCount: c._count.members,
          meetup: c.meetup,
          lastMessage: c.messages[0] ?? null,
          lastMessageAt: c.lastMessageAt,
          unread,
        };
      }),
    );
    res.json({ items, unreadTotal: items.reduce((a, i) => a + i.unread, 0) });
  }),
);

// POST /api/conversations — open a DM (idempotent) or create a group
conversationsRouter.post(
  "/",
  ah(async (req, res) => {
    const body = parse(
      z.discriminatedUnion("type", [
        z.object({ type: z.literal("DIRECT"), userId: z.string() }),
        z.object({ type: z.literal("GROUP"), name: z.string().trim().min(2).max(80), memberIds: z.array(z.string()).min(1).max(100) }),
      ]),
      req.body,
    );
    const userId = me(req).id;
    if (body.type === "DIRECT") {
      if (body.userId === userId) throw badRequest("You can't message yourself");
      const other = await prisma.user.findUnique({ where: { id: body.userId } });
      if (!other) throw notFound("User");
      const directKey = [userId, body.userId].sort().join(":");
      const convo = await prisma.conversation.upsert({
        where: { directKey },
        create: { type: "DIRECT", directKey, members: { create: [{ userId }, { userId: body.userId }] } },
        update: {},
      });
      return res.status(201).json(convo);
    }
    const ids = [...new Set([userId, ...body.memberIds])];
    const found = await prisma.user.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw badRequest("One or more members don't exist");
    const convo = await prisma.conversation.create({
      data: { type: "GROUP", name: body.name, members: { create: ids.map((id) => ({ userId: id })) } },
    });
    const creator = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } });
    await Promise.all(
      ids
        .filter((id) => id !== userId)
        .map((id) =>
          notify(id, {
            type: "GROUP_INVITE",
            title: `${creator.name} added you to “${body.name}”`,
            body: "Open the group chat to say hello.",
            link: `/messages/${convo.id}`,
          }),
        ),
    );
    res.status(201).json(convo);
  }),
);

conversationsRouter.get(
  "/:id",
  ah(async (req, res) => {
    const m = await membership(param(req, "id"), me(req).id);
    const members = await prisma.conversationMember.findMany({
      where: { conversationId: m.conversationId },
      include: { user: userCard },
    });
    res.json({ ...m.conversation, members: members.map((x) => x.user) });
  }),
);

// GET /api/conversations/:id/messages?before=<ISO>&limit= — newest page first, returned oldest→newest
conversationsRouter.get(
  "/:id/messages",
  ah(async (req, res) => {
    const q = parse(z.object({ before: z.coerce.date().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }), req.query);
    const m = await membership(param(req, "id"), me(req).id);
    const rows = await prisma.message.findMany({
      where: { conversationId: m.conversationId, removedAt: null, ...(q.before && { createdAt: { lt: q.before } }) },
      orderBy: { createdAt: "desc" },
      take: q.limit + 1,
      include: { sender: userCard },
    });
    const hasMore = rows.length > q.limit;
    const items = rows.slice(0, q.limit).reverse();
    res.json({ items, nextBefore: hasMore ? items[0].createdAt : null });
  }),
);

conversationsRouter.post(
  "/:id/messages",
  ah(async (req, res) => {
    const { body } = parse(z.object({ body: z.string().trim().min(1).max(4000) }), req.body);
    const userId = me(req).id;
    const m = await membership(param(req, "id"), userId);
    const now = new Date();
    const [message] = await prisma.$transaction([
      prisma.message.create({ data: { conversationId: m.conversationId, senderId: userId, body }, include: { sender: userCard } }),
      prisma.conversation.update({ where: { id: m.conversationId }, data: { lastMessageAt: now } }),
      prisma.conversationMember.update({
        where: { conversationId_userId: { conversationId: m.conversationId, userId } },
        data: { lastReadAt: now },
      }),
    ]);
    // Fan out over SSE; group messages also respect each member's "Group messages" preference.
    const others = await prisma.conversationMember.findMany({
      where: { conversationId: m.conversationId, userId: { not: userId } },
      include: { user: { select: { groupMessageAlerts: true } } },
    });
    for (const o of others) {
      publish(o.userId, { type: "message", conversationId: m.conversationId, message });
      if (m.conversation.type === "DIRECT" || o.user.groupMessageAlerts) {
        // Lightweight notification; clients can collapse these per conversation.
        void notify(o.userId, {
          type: "NEW_MESSAGE",
          title: m.conversation.type === "DIRECT" ? `${message.sender.name}` : `${message.sender.name} in ${m.conversation.name}`,
          body: body.slice(0, 140),
          link: `/messages/${m.conversationId}`,
        });
      }
    }
    res.status(201).json(message);
  }),
);

conversationsRouter.post(
  "/:id/read",
  ah(async (req, res) => {
    const m = await membership(param(req, "id"), me(req).id);
    await prisma.conversationMember.update({
      where: { conversationId_userId: { conversationId: m.conversationId, userId: m.userId } },
      data: { lastReadAt: new Date() },
    });
    res.json({ ok: true });
  }),
);

conversationsRouter.delete(
  "/:id/messages/:messageId",
  ah(async (req, res) => {
    const msg = await prisma.message.findFirst({ where: { id: param(req, "messageId"), conversationId: param(req, "id") } });
    if (!msg) throw notFound("Message");
    if (msg.senderId !== me(req).id) throw forbidden();
    await prisma.message.update({ where: { id: msg.id }, data: { removedAt: new Date() } });
    res.json({ ok: true });
  }),
);

// ───────────── GET /api/events — Server-Sent Events stream for the signed-in user
export const eventsRouter = Router();

// Browsers' EventSource can't set headers, so the token may be passed as ?access_token=.
eventsRouter.use((req, _res, next) => {
  if (!req.headers.authorization && typeof req.query.access_token === "string") {
    req.headers.authorization = `Bearer ${req.query.access_token}`;
  }
  next();
});

// GET /api/events/routes/:id — public stream of a route's discussion (no sign-in needed to read)
eventsRouter.get("/routes/:id", (req, res) => {
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.flushHeaders();
  res.write(`event: ready\ndata: {}\n\n`);
  const unsubscribe = subscribeRoute(param(req, "id"), (e) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
  const ping = setInterval(() => res.write(`: ping\n\n`), 25_000);
  req.on("close", () => {
    clearInterval(ping);
    unsubscribe();
  });
});

eventsRouter.get("/", requireAuth, (req, res) => {
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.flushHeaders();
  res.write(`event: ready\ndata: {}\n\n`);
  const unsubscribe = subscribe(me(req).id, (e) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
  const ping = setInterval(() => res.write(`: ping\n\n`), 25_000);
  req.on("close", () => {
    clearInterval(ping);
    unsubscribe();
  });
});

import { prisma } from "../db";
import { publish } from "./events";

export async function notify(userId: string, n: { type: string; title: string; body?: string; link?: string }) {
  const notification = await prisma.notification.create({ data: { userId, ...n } });
  publish(userId, { type: "notification", notification });
  return notification;
}

/** Record a moderation action for the dashboard's activity log. actorId null = system. */
export function logModeration(
  actorId: string | null,
  action: string,
  target: { type: string; id: string },
  summary: string,
) {
  return prisma.moderationLog.create({
    data: { actorId, action, targetType: target.type, targetId: target.id, summary },
  });
}

import { EventEmitter } from "node:events";

/**
 * In-process event bus feeding the per-user Server-Sent Events stream (GET /api/events).
 * Swap for Redis pub/sub when running more than one server instance.
 */
const bus = new EventEmitter();
bus.setMaxListeners(0);

export type LiveEvent =
  | { type: "message"; conversationId: string; message: unknown }
  | { type: "notification"; notification: unknown }
  | { type: "hazard"; routeId: string; report: unknown };

export function publish(userId: string, event: LiveEvent) {
  bus.emit(`user:${userId}`, event);
}

export function subscribe(userId: string, fn: (e: LiveEvent) => void) {
  bus.on(`user:${userId}`, fn);
  return () => bus.off(`user:${userId}`, fn);
}

import { EventEmitter } from "node:events";

/**
 * In-process event bus feeding the Server-Sent Events streams:
 * per user (GET /api/events) and per route discussion (GET /api/events/routes/:id).
 * Swap for Redis pub/sub when running more than one server instance.
 */
const bus = new EventEmitter();
bus.setMaxListeners(0);

export type LiveEvent =
  | { type: "message"; conversationId: string; message: unknown }
  | { type: "notification"; notification: unknown }
  | { type: "hazard"; routeId: string; report: unknown };

export type RouteEvent = { type: "comment"; routeId: string; comment: unknown };

export function publish(userId: string, event: LiveEvent) {
  bus.emit(`user:${userId}`, event);
}

export function subscribe(userId: string, fn: (e: LiveEvent) => void) {
  bus.on(`user:${userId}`, fn);
  return () => bus.off(`user:${userId}`, fn);
}

/** Everyone viewing a route's page (signed in or not) gets its new discussion messages. */
export function publishRoute(routeId: string, event: RouteEvent) {
  bus.emit(`route:${routeId}`, event);
}

export function subscribeRoute(routeId: string, fn: (e: RouteEvent) => void) {
  bus.on(`route:${routeId}`, fn);
  return () => bus.off(`route:${routeId}`, fn);
}

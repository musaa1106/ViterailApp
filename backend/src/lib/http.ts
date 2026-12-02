import type { NextFunction, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { badRequest } from "./errors";

/** Wrap an async handler so rejections reach the error middleware. */
export const ah =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw badRequest("Validation failed", z.flattenError(result.error));
  }
  return result.data;
}

/** Express 4 route params are always strings; this narrows the type. */
export const param = (req: Request, name: string): string => String(req.params[name]);

export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().optional(),
});

/** Cursor pagination helper for Prisma findMany (id-based cursor). */
export function paginate(q: { limit: number; cursor?: string }) {
  return {
    take: q.limit + 1,
    ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
  };
}

export function pageResult<T extends { id: string }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return { items, nextCursor: hasMore ? items[items.length - 1].id : null };
}

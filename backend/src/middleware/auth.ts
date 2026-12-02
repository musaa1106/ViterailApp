import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { Role } from "@prisma/client";
import { config } from "../config";
import { prisma } from "../db";
import { forbidden, unauthorized } from "../lib/errors";

export interface AuthUser {
  id: string;
  role: Role;
  name: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: { id: string; role: Role }) {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn as jwt.SignOptions["expiresIn"],
  });
}

async function resolveUser(req: Request): Promise<AuthUser | undefined> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return undefined;
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(header.slice(7), config.jwtSecret) as jwt.JwtPayload;
  } catch {
    throw unauthorized("Invalid or expired token");
  }
  const user = await prisma.user.findUnique({
    where: { id: String(payload.sub) },
    select: { id: true, role: true, name: true, status: true },
  });
  if (!user) throw unauthorized("Account no longer exists");
  if (user.status === "SUSPENDED") throw forbidden("This account is suspended");
  return { id: user.id, role: user.role, name: user.name };
}

/** Attaches req.user if a valid token is present; never rejects anonymous requests. */
export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  resolveUser(req)
    .then((u) => {
      req.user = u;
      next();
    })
    .catch(next);
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  resolveUser(req)
    .then((u) => {
      if (!u) return next(unauthorized());
      req.user = u;
      next();
    })
    .catch(next);
}

const rank: Record<Role, number> = { MEMBER: 0, MODERATOR: 1, ADMIN: 2 };

export function requireRole(min: Role) {
  return (req: Request, res: Response, next: NextFunction) =>
    requireAuth(req, res, (err?: unknown) => {
      if (err) return next(err);
      if (rank[req.user!.role] < rank[min]) return next(forbidden());
      next();
    });
}

export const isModerator = (u?: AuthUser) => !!u && rank[u.role] >= rank.MODERATOR;

/** Narrow req.user after requireAuth. */
export const me = (req: Request): AuthUser => {
  if (!req.user) throw unauthorized();
  return req.user;
};

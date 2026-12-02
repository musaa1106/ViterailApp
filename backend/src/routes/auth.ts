import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { badRequest, conflict, unauthorized } from "../lib/errors";
import { ah, parse } from "../lib/http";
import { me, requireAuth, signToken } from "../middleware/auth";
import { slugify } from "../services/routePresenter";

const router = Router();

export const selfSelect = {
  id: true,
  email: true,
  name: true,
  handle: true,
  avatarUrl: true,
  bio: true,
  regency: true,
  activities: true,
  role: true,
  weeklyGoalKm: true,
  offRouteAlerts: true,
  offRouteDistanceM: true,
  offRouteSeconds: true,
  hazardAlerts: true,
  groupMessageAlerts: true,
  pushEnabled: true,
  lightingTips: true,
  createdAt: true,
} as const;

export function presentSelf<T extends { activities: string }>(u: T) {
  return { ...u, activities: u.activities ? u.activities.split(",") : [] };
}

const registerBody = z.object({
  name: z.string().trim().min(2).max(60),
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

async function uniqueHandle(name: string) {
  const base = slugify(name).replace(/-/g, "_").slice(0, 20) || "rider";
  let handle = base;
  for (let i = 2; await prisma.user.findUnique({ where: { handle }, select: { id: true } }); i++) handle = `${base}${i}`;
  return handle;
}

router.post(
  "/register",
  ah(async (req, res) => {
    const body = parse(registerBody, req.body);
    if (await prisma.user.findUnique({ where: { email: body.email } })) {
      throw conflict("An account with that email already exists");
    }
    const user = await prisma.user.create({
      data: {
        name: body.name,
        email: body.email,
        handle: await uniqueHandle(body.name),
        passwordHash: await bcrypt.hash(body.password, 10),
      },
      select: selfSelect,
    });
    res.status(201).json({ token: signToken(user), user: presentSelf(user) });
  }),
);

const loginBody = z.object({ email: z.string().transform((e) => e.toLowerCase()), password: z.string() });

router.post(
  "/login",
  ah(async (req, res) => {
    const body = parse(loginBody, req.body);
    const found = await prisma.user.findUnique({ where: { email: body.email } });
    if (!found || !(await bcrypt.compare(body.password, found.passwordHash))) {
      throw unauthorized("Email or password is incorrect");
    }
    if (found.status === "SUSPENDED") throw unauthorized("This account is suspended");
    const user = await prisma.user.findUniqueOrThrow({ where: { id: found.id }, select: selfSelect });
    res.json({ token: signToken(user), user: presentSelf(user) });
  }),
);

router.get(
  "/me",
  requireAuth,
  ah(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: me(req).id }, select: selfSelect });
    res.json({ user: presentSelf(user) });
  }),
);

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

/**
 * Always responds 200 so the endpoint can't be used to discover accounts.
 * In development the reset token is returned/logged; in production wire this to an email provider.
 */
router.post(
  "/forgot-password",
  ah(async (req, res) => {
    const { email } = parse(z.object({ email: z.string().transform((e) => e.toLowerCase()) }), req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    let devToken: string | undefined;
    if (user) {
      const token = crypto.randomBytes(24).toString("hex");
      await prisma.user.update({
        where: { id: user.id },
        data: { resetTokenHash: sha256(token), resetTokenExpires: new Date(Date.now() + 60 * 60_000) },
      });
      if (process.env.NODE_ENV !== "production") {
        devToken = token;
        console.info(`[dev] password reset token for ${email}: ${token}`);
      }
      // TODO(production): send `token` in a reset link via your email provider.
    }
    res.json({ ok: true, message: "If that email has an account, we've sent a reset link.", ...(devToken ? { devToken } : {}) });
  }),
);

router.post(
  "/reset-password",
  ah(async (req, res) => {
    const body = parse(z.object({ token: z.string().min(10), password: z.string().min(8).max(200) }), req.body);
    const user = await prisma.user.findFirst({
      where: { resetTokenHash: sha256(body.token), resetTokenExpires: { gt: new Date() } },
    });
    if (!user) throw badRequest("This reset link is invalid or has expired");
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(body.password, 10), resetTokenHash: null, resetTokenExpires: null },
    });
    res.json({ ok: true });
  }),
);

export default router;

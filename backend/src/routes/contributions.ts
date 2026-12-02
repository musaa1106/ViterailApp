import fs from "node:fs/promises";
import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { badRequest, conflict, notFound } from "../lib/errors";
import { profileStats, type LatLng } from "../lib/geo";
import { parseGpx } from "../lib/gpx";
import { ah, param, parse } from "../lib/http";
import { publicUrl, routeFileUpload } from "../lib/upload";
import { me, requireAuth } from "../middleware/auth";
import { estimateDurationMin, uniqueSlug } from "../services/routePresenter";
import { computePathStats } from "../services/routeImport";

const router = Router();
router.use(requireAuth);

const json = (v: unknown) => v as Prisma.InputJsonValue;
const LatLngT = z.union([z.tuple([z.number(), z.number()]), z.tuple([z.number(), z.number(), z.number()])]);
const Path = z.array(LatLngT).min(2, "A route needs at least two points").max(20_000);

/**
 * POST /api/contributions/imports — step 1 "Add your path".
 *   multipart: method=GPX, file=<.gpx>
 *   json:      { method: "DRAWN", path: [[lat,lng], ...] }
 * Both return the draft immediately with distance and elevation filled in.
 */
router.post(
  "/imports",
  routeFileUpload.single("file"),
  ah(async (req, res) => {
    const method = parse(z.enum(["GPX", "DRAWN"]), req.body.method);
    const userId = me(req).id;

    if (method === "DRAWN") {
      const path = parse(Path, req.body.path) as LatLng[];
      const stats = await computePathStats(path);
      const job = await prisma.routeImportJob.create({
        data: { userId, method, path: json(stats.path), distanceKm: stats.distanceKm, elevationGainM: stats.elevationGainM },
      });
      return res.status(201).json(job);
    }

    const file = req.file;
    if (!file) throw badRequest("Attach a .gpx file in the `file` field");
    const gpx = parseGpx(await fs.readFile(file.path, "utf8"));
    if (gpx.points.length < 2) throw badRequest("That GPX file doesn't contain a track");
    // GPX timestamps are private — only the geometry is kept.
    const stats = await computePathStats(gpx.points);
    const job = await prisma.routeImportJob.create({
      data: {
        userId,
        method,
        fileUrl: publicUrl(file.filename),
        fileName: gpx.name ?? file.originalname,
        path: json(stats.path),
        distanceKm: stats.distanceKm,
        elevationGainM: stats.elevationGainM,
      },
    });
    res.status(201).json(job);
  }),
);

async function ownJob(userId: string, id: string) {
  const job = await prisma.routeImportJob.findFirst({ where: { id, userId } });
  if (!job) throw notFound("Import");
  return job;
}

// GET /api/contributions/imports/:id — the draft shown on "Confirm route" (10c)
router.get(
  "/imports/:id",
  ah(async (req, res) => {
    res.json(await ownJob(me(req).id, param(req, "id")));
  }),
);

// PUT /api/contributions/imports/:id/path — "Adjust path" on 10c / 10d
router.put(
  "/imports/:id/path",
  ah(async (req, res) => {
    const job = await ownJob(me(req).id, param(req, "id"));
    if (job.routeId) throw conflict("This import was already submitted");
    const path = parse(Path, req.body.path) as LatLng[];
    const stats = await computePathStats(path);
    const updated = await prisma.routeImportJob.update({
      where: { id: job.id },
      data: { path: json(stats.path), distanceKm: stats.distanceKm, elevationGainM: stats.elevationGainM },
    });
    res.json(updated);
  }),
);

const detailsBody = z.object({
  name: z.string().trim().min(3).max(80),
  description: z.string().trim().min(10, "Describe the route in at least 10 characters").max(4000),
  activityType: z.enum(["RUNNING", "TRAIL_RUNNING", "ROAD_CYCLING", "GRAVEL_CYCLING", "MOUNTAIN_BIKING"]),
  surface: z.enum(["ASPHALT", "GRAVEL", "DIRT", "MIXED"]),
  area: z.string().trim().min(2).max(60),
  regency: z.enum(["Sleman", "Yogyakarta", "Bantul", "Gunungkidul", "Kulon Progo"]),
  trafficDensity: z.enum(["LOW", "MEDIUM", "HIGH"]).default("LOW"),
  lighting: z.enum(["WELL_LIT", "PARTLY_LIT", "UNLIT"]).default("PARTLY_LIT"),
  lightingNote: z.string().max(200).optional(),
  hideEndpoints: z.boolean().default(true), // "Hide start and finish" (on by default)
});

// POST /api/contributions/imports/:id/submit — step 3 "Details" → route goes to the review queue
router.post(
  "/imports/:id/submit",
  ah(async (req, res) => {
    const job = await ownJob(me(req).id, param(req, "id"));
    if (job.routeId) throw conflict("This import was already submitted");
    const body = parse(detailsBody, req.body);
    const path = job.path as unknown as LatLng[];
    const { maxElevationM, maxGradePct } = profileStats(path);
    const route = await prisma.route.create({
      data: {
        ...body,
        slug: await uniqueSlug(body.name),
        path: json(path),
        distanceKm: job.distanceKm ?? 0,
        elevationGainM: job.elevationGainM ?? 0,
        maxElevationM,
        maxGradePct,
        estDurationMin: estimateDurationMin(body.activityType, job.distanceKm ?? 0, job.elevationGainM ?? 0),
        status: "PENDING",
        source: job.method,
        originalUploadUrl: job.fileUrl,
        authorId: me(req).id,
      },
    });
    await prisma.routeImportJob.update({ where: { id: job.id }, data: { routeId: route.id } });
    res.status(201).json({
      route,
      message: "Your route will show as “Pending review” in My Contributions until a moderator approves it.",
    });
  }),
);

// PUT /api/contributions/:routeId — edit & resubmit a rejected (or still pending) route
router.put(
  "/:routeId",
  ah(async (req, res) => {
    const route = await prisma.route.findFirst({ where: { id: param(req, "routeId"), authorId: me(req).id } });
    if (!route) throw notFound("Contribution");
    if (route.status === "APPROVED") throw conflict("Approved routes can't be edited here — post a condition update instead");
    const body = parse(detailsBody.partial().extend({ path: Path.optional() }), req.body);
    const { path, ...details } = body;
    let geo = {};
    if (path) {
      const stats = await computePathStats(path as LatLng[]);
      geo = { path: json(stats.path), distanceKm: stats.distanceKm, elevationGainM: stats.elevationGainM, ...profileStats(stats.path) };
    }
    const updated = await prisma.route.update({
      where: { id: route.id },
      data: { ...details, ...geo, status: "PENDING", rejectionReason: null, reviewedAt: null, reviewedById: null },
    });
    res.json(updated);
  }),
);

export default router;

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { config } from "../config";
import { badRequest } from "./errors";

fs.mkdirSync(config.uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: config.uploadDir,
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, "") || "";
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`);
  },
});

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const imageUpload = multer({
  storage,
  limits: { fileSize: config.maxUploadBytes, files: 10 },
  fileFilter: (_req, file, cb) =>
    IMAGE_TYPES.includes(file.mimetype) ? cb(null, true) : cb(badRequest("Only JPG, PNG or WebP images are allowed")),
});

/** Accepts a GPX file for route import. */
export const routeFileUpload = multer({
  storage,
  limits: { fileSize: config.maxUploadBytes, files: 1 },
  fileFilter: (_req, file, cb) => {
    return file.originalname.toLowerCase().endsWith(".gpx")
      ? cb(null, true)
      : cb(badRequest("Upload a .gpx file (export it from Strava, Garmin Connect or Komoot)"));
  },
});

export const publicUrl = (filename: string) => `/uploads/${filename}`;

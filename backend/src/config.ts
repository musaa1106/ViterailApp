import "dotenv/config";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Missing required env var ${name}`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: required("JWT_SECRET", process.env.NODE_ENV === "test" ? "test-secret" : undefined),
  jwtExpiresIn: "7d",
  corsOrigin: process.env.CORS_ORIGIN ?? "*",
  uploadDir: process.env.UPLOAD_DIR ?? "uploads",
  maxUploadBytes: 10 * 1024 * 1024, // "JPG or PNG, up to 10 MB each"
  /** Region the app serves — Daerah Istimewa Yogyakarta. */
  region: { name: "Yogyakarta", lat: -7.7956, lng: 110.3695, tzOffsetHours: 7 },
  /** Confirmations needed before a condition report auto-publishes a hazard banner. */
  hazardBannerConfirmations: 4,
  /** Off-route alerts: default thresholds (overridable per user). */
  offRoute: { distanceM: 50, seconds: 30 },
};

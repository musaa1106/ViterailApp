import type { Activity, Lighting, RouteCardData, Severity, Surface, Traffic } from "./types";

export const ACTIVITY_LABEL: Record<Activity, string> = {
  RUNNING: "Running",
  TRAIL_RUNNING: "Trail running",
  ROAD_CYCLING: "Road cycling",
  GRAVEL_CYCLING: "Trail cycling",
  MOUNTAIN_BIKING: "Mountain biking",
};
export const SURFACE_LABEL: Record<Surface, string> = { ASPHALT: "Asphalt", GRAVEL: "Gravel", DIRT: "Dirt", MIXED: "Mixed" };
/** Route line colour on maps, by main surface (shown with a legend on Explore). */
export const SURFACE_LINE: Record<Surface, string> = { ASPHALT: "#285E4B", GRAVEL: "#C07A1A", DIRT: "#A8432E", MIXED: "#3F6FB5" };
export const POI_TYPES = ["WATER", "WARUNG", "REPAIR", "VIEWPOINT", "TOILET", "PARKING", "OTHER"] as const;
export const POI_LABEL: Record<string, string> = { WATER: "Water station", WARUNG: "Warung", REPAIR: "Bike repair", VIEWPOINT: "Viewpoint", TOILET: "Toilet", PARKING: "Parking", OTHER: "Other" };
export const TRAFFIC_LABEL: Record<Traffic, string> = { LOW: "Low traffic", MEDIUM: "Some traffic", HIGH: "Busy" };
export const LIGHTING_LABEL: Record<Lighting, string> = { WELL_LIT: "Well lit", PARTLY_LIT: "Partly lit", UNLIT: "Unlit" };
export const REGENCIES = ["Sleman", "Yogyakarta", "Bantul", "Gunungkidul", "Kulon Progo"] as const;

export const isCycling = (a: Activity) => a === "ROAD_CYCLING" || a === "GRAVEL_CYCLING" || a === "MOUNTAIN_BIKING";

/**
 * Difficulty label shown on cards (Easy / Moderate / Hard). The API has no difficulty field,
 * so it's derived from climbing per km and distance.
 */
export function difficulty(r: Pick<RouteCardData, "distanceKm" | "elevationGainM" | "activityType">) {
  const perKm = r.distanceKm ? r.elevationGainM / r.distanceKm : 0;
  const long = isCycling(r.activityType) ? r.distanceKm > 60 : r.distanceKm > 21;
  if (perKm >= 25 || r.elevationGainM >= 500) return "Hard";
  if (perKm >= 8 || long || r.elevationGainM >= 200) return "Moderate";
  return "Easy";
}

export const km = (v: number | null | undefined, digits = 1) => `${(v ?? 0).toFixed(digits)} km`;
export const meters = (v: number | null | undefined) => `${Math.round(v ?? 0).toLocaleString("en-US")} m`;

export function duration(min: number | null | undefined) {
  if (!min) return "—";
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h} h ${m} m` : `${m} m`;
}
export function clock(sec: number) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}
export function hoursMinutes(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

export function timeAgo(iso: string | null | undefined) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  const d = Math.floor(s / 86400);
  if (d === 1) return "Yesterday";
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** Short time for chat lists: 09:12, Yesterday, Mon, 12 Nov. */
export function chatTime(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const days = Math.floor((startOfDay(now) - startOfDay(d)) / 86400000);
  if (days === 0) return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString("en-GB", { weekday: "short" });
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const dayNum = (iso: string) => new Date(iso).getDate();
export const monthShort = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { month: "short" }).toUpperCase();
export const weekdayShort = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { weekday: "short" });

export function initials(name: string | null | undefined) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts.at(-1)![0] : (parts[0]?.[1] ?? ""))).toUpperCase();
}
/** "Dewi Anggraini" → "Dewi A." as used across the design. */
export function shortName(name: string | null | undefined) {
  if (!name) return "";
  const p = name.trim().split(/\s+/);
  return p.length > 1 ? `${p[0]} ${p.at(-1)![0]}.` : p[0];
}

export const SEVERITY_TAG: Record<Severity, "tag-neutral" | "tag-mint" | "tag-warning" | "tag-dark"> = {
  LOW: "tag-neutral",
  MEDIUM: "tag-neutral",
  HIGH: "tag-warning",
  URGENT: "tag-warning",
};
export const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

export function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 11 ? "Selamat pagi" : h < 15 ? "Selamat siang" : h < 19 ? "Selamat sore" : "Selamat malam";
}

import type { LatLng } from "./geo";

export interface ParsedGpx {
  name?: string;
  points: LatLng[];
  times: (number | undefined)[];
}

const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`));
  return m ? Number(m[1]) : NaN;
};

/**
 * Minimal GPX reader for tracks exported from Strava, Garmin Connect or Komoot.
 * Reads <trkpt> (falling back to <rtept>) with optional <ele> and <time>.
 */
export function parseGpx(xml: string): ParsedGpx {
  const name = xml.match(/<name>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/name>/)?.[1]?.trim();
  const pointRe = /<(trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g;
  const all: { kind: string; p: LatLng; t?: number }[] = [];
  for (const m of xml.matchAll(pointRe)) {
    const lat = attr(m[2], "lat");
    const lon = attr(m[2], "lon");
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const body = m[3] ?? "";
    const ele = body.match(/<ele>([^<]+)<\/ele>/)?.[1];
    const time = body.match(/<time>([^<]+)<\/time>/)?.[1];
    const p: LatLng = ele !== undefined && Number.isFinite(Number(ele)) ? [lat, lon, Number(ele)] : [lat, lon];
    all.push({ kind: m[1], p, t: time ? Date.parse(time) : undefined });
  }
  const trk = all.filter((x) => x.kind === "trkpt");
  const chosen = trk.length ? trk : all;
  return { name, points: chosen.map((x) => x.p), times: chosen.map((x) => x.t) };
}

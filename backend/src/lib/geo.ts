/** Geometry helpers. Points are [lat, lng, ele?] tuples. */
export type LatLng = [number, number] | [number, number, number];

const R = 6_371_000; // earth radius, metres
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Cumulative distance (metres) at each vertex. */
export function cumulativeM(path: LatLng[]): number[] {
  const out = [0];
  for (let i = 1; i < path.length; i++) out.push(out[i - 1] + haversineM(path[i - 1], path[i]));
  return out;
}

export const pathLengthKm = (path: LatLng[]) => (path.length < 2 ? 0 : cumulativeM(path).at(-1)! / 1000);

/** Total climb in metres, ignoring sub-threshold jitter from GPS noise. */
export function elevationGainM(path: LatLng[], noiseM = 2): number {
  let gain = 0;
  let ref: number | undefined;
  for (const p of path) {
    const e = p[2];
    if (e === undefined) continue;
    if (ref === undefined) {
      ref = e;
      continue;
    }
    if (e - ref >= noiseM) {
      gain += e - ref;
      ref = e;
    } else if (ref - e >= noiseM) {
      ref = e;
    }
  }
  return Math.round(gain);
}

export interface ElevationSample {
  km: number;
  ele: number;
  gradePct: number;
}

/** Elevation profile resampled every `stepKm`, with grade over each step (Route Detail chart). */
export function elevationProfile(path: LatLng[], stepKm = 0.25): ElevationSample[] {
  if (path.length < 2 || path[0][2] === undefined) return [];
  const cum = cumulativeM(path);
  const total = cum.at(-1)!;
  const samples: ElevationSample[] = [];
  let j = 0;
  for (let m = 0; m <= total + 1e-6; m += stepKm * 1000) {
    while (j < cum.length - 2 && cum[j + 1] < m) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const t = Math.min(1, Math.max(0, (m - cum[j]) / seg));
    const e0 = path[j][2] ?? 0;
    const e1 = path[j + 1][2] ?? e0;
    const ele = e0 + (e1 - e0) * t;
    const prev = samples.at(-1);
    const gradePct = prev ? ((ele - prev.ele) / (stepKm * 1000)) * 100 : 0;
    samples.push({ km: +(m / 1000).toFixed(2), ele: Math.round(ele), gradePct: +gradePct.toFixed(1) });
  }
  return samples;
}

export function profileStats(path: LatLng[]) {
  const prof = elevationProfile(path);
  if (!prof.length) return { maxElevationM: null, maxGradePct: null };
  return {
    maxElevationM: Math.max(...prof.map((p) => p.ele)),
    maxGradePct: Math.max(...prof.map((p) => p.gradePct)),
  };
}

/** Equirectangular projection to local metres — accurate enough at route scale. */
function toXY(p: LatLng, lat0: number): [number, number] {
  return [rad(p[1]) * R * Math.cos(rad(lat0)), rad(p[0]) * R];
}

export interface Projection {
  distanceM: number; // perpendicular distance from the route
  alongM: number; // distance along the route of the closest point
  segmentIndex: number;
}

/** Closest point on a polyline to `p`. Used for off-route detection and progress. */
export function projectOntoPath(p: LatLng, path: LatLng[], cum = cumulativeM(path)): Projection {
  const lat0 = p[0];
  const [px, py] = toXY(p, lat0);
  let best: Projection = { distanceM: Infinity, alongM: 0, segmentIndex: 0 };
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, ay] = toXY(path[i], lat0);
    const [bx, by] = toXY(path[i + 1], lat0);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    const cx = ax + t * dx;
    const cy = ay + t * dy;
    const d = Math.hypot(px - cx, py - cy);
    if (d < best.distanceM) {
      best = { distanceM: d, alongM: cum[i] + t * (cum[i + 1] - cum[i]), segmentIndex: i };
    }
  }
  return best;
}

export function bearing(a: LatLng, b: LatLng): number {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x =
    Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export interface Direction {
  km: number;
  instruction: string;
  street?: string;
  maneuver: "start" | "straight" | "slight_left" | "left" | "sharp_left" | "slight_right" | "right" | "sharp_right" | "arrive";
}

/**
 * Derive turn-by-turn steps from geometry when a route has no curated directions.
 * Detects heading changes over a ~60 m look-around window.
 */
export function deriveDirections(path: LatLng[]): Direction[] {
  if (path.length < 2) return [];
  const cum = cumulativeM(path);
  const steps: Direction[] = [{ km: 0, instruction: "Start", maneuver: "start" }];
  let lastTurnM = -Infinity;
  for (let i = 1; i < path.length - 1; i++) {
    let a = i - 1;
    while (a > 0 && cum[i] - cum[a] < 60) a--;
    let b = i + 1;
    while (b < path.length - 1 && cum[b] - cum[i] < 60) b++;
    let delta = bearing(path[i], path[b]) - bearing(path[a], path[i]);
    delta = ((delta + 540) % 360) - 180; // -180..180, positive = right
    const abs = Math.abs(delta);
    if (abs < 30 || cum[i] - lastTurnM < 120) continue;
    const side = delta > 0 ? "right" : "left";
    const maneuver = (abs > 120 ? `sharp_${side}` : abs > 50 ? side : `slight_${side}`) as Direction["maneuver"];
    const verb = maneuver.startsWith("slight") ? `Keep ${side}` : maneuver.startsWith("sharp") ? `Sharp ${side}` : `Turn ${side}`;
    steps.push({ km: +(cum[i] / 1000).toFixed(2), instruction: verb, maneuver });
    lastTurnM = cum[i];
  }
  steps.push({ km: +(cum.at(-1)! / 1000).toFixed(2), instruction: "Arrive at finish", maneuver: "arrive" });
  return steps;
}

/** Drop the first and last `metres` of a path (privacy zone: "first and last 200 m are hidden"). */
export function trimEnds(path: LatLng[], metres = 200): LatLng[] {
  if (path.length < 3) return path;
  const cum = cumulativeM(path);
  const total = cum.at(-1)!;
  if (total <= metres * 2.5) return path; // too short to hide safely — keep as-is
  return path.filter((_, i) => cum[i] >= metres && cum[i] <= total - metres);
}

export function bbox(path: LatLng[]) {
  const lats = path.map((p) => p[0]);
  const lngs = path.map((p) => p[1]);
  return { minLat: Math.min(...lats), minLng: Math.min(...lngs), maxLat: Math.max(...lats), maxLng: Math.max(...lngs) };
}

/** Douglas–Peucker simplification (tolerance in metres) to keep stored paths small. */
export function simplify(path: LatLng[], toleranceM = 5): LatLng[] {
  if (path.length <= 2) return path;
  const lat0 = path[0][0];
  const pts = path.map((p) => toXY(p, lat0));
  const keep = new Uint8Array(path.length);
  keep[0] = keep[path.length - 1] = 1;
  const stack: [number, number][] = [[0, path.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let maxD = 0;
    let idx = -1;
    const [ax, ay] = pts[s];
    const [bx, by] = pts[e];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx !== -1 && maxD > toleranceM) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return path.filter((_, i) => keep[i]);
}

import mapBase from "../assets/art/map-base.svg";
import rowBase from "../assets/art/row-base.svg";
import type { LatLng } from "../lib/types";

/**
 * Route thumbnail (Figma: Route Thumbnail / Route Row thumb). The background is the design's map art
 * (with its placeholder route removed); the route line is the route's real path, scaled to fit,
 * drawn with the same stroke and start/finish dots as the design.
 */
export function RouteThumb({ path, variant = "card" }: { path?: LatLng[] | null; variant?: "card" | "row" | "wide" }) {
  const isRow = variant === "row";
  const w = isRow ? 96 : 384;
  const h = isRow ? 72 : 200;
  const pad = isRow ? 12 : 34;
  const pts = project(path ?? [], w, h, pad);
  const d = pts.length ? `M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("L")}` : "";
  const start = pts[0];
  const end = pts.at(-1);
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio={variant === "wide" ? "xMidYMid slice" : "none"}
      style={isRow ? { position: "absolute", left: -12, top: 0, width: 96, height: 72 } : { position: "absolute", inset: 0, width: "100%", height: "100%" }}
      aria-hidden="true"
    >
      <image href={isRow ? rowBase : mapBase} width={w} height={h} preserveAspectRatio="none" />
      {d && (
        <>
          <path d={d} fill="none" stroke="#285E4B" strokeWidth={isRow ? 3 : 4} strokeLinecap="round" strokeLinejoin="round" />
          {start && <circle cx={start[0]} cy={start[1]} r={isRow ? 4 : 7} fill="#0C1514" stroke="#fff" strokeWidth={isRow ? 0 : 3} />}
          {end && <circle cx={end[0]} cy={end[1]} r={isRow ? 4 : 7} fill="#fff" stroke="#0C1514" strokeWidth={isRow ? 2 : 3} />}
        </>
      )}
    </svg>
  );
}

/** Equirectangular projection of lat/lng into the box, preserving aspect ratio. */
function project(path: LatLng[], w: number, h: number, pad: number): [number, number][] {
  if (path.length < 2) return [];
  const lats = path.map((p) => p[0]);
  const lngs = path.map((p) => p[1]);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const kx = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180));
  const spanX = Math.max((maxLng - minLng) * kx, 1e-6);
  const spanY = Math.max(maxLat - minLat, 1e-6);
  const s = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY);
  const ox = (w - spanX * s) / 2;
  const oy = (h - spanY * s) / 2;
  return path.map((p) => [ox + (p[1] - minLng) * kx * s, oy + (maxLat - p[0]) * s]);
}

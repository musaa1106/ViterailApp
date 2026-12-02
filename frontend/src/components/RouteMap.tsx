import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, type ReactNode } from "react";
import { MapContainer, Marker, Polyline, TileLayer, useMap } from "react-leaflet";
import type { LatLng } from "../lib/types";

// OpenStreetMap tiles (no API key). CSS in app.css tints them toward the design's soft mint map style;
// set VITE_TILE_URL to use another provider in production (OSM's own servers are for light use only).
const TILES = import.meta.env.VITE_TILE_URL ?? "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const YOGYA: [number, number] = [-7.7956, 110.3695];

export const divIcon = (className: string, html = "", size = 12) =>
  L.divIcon({ className: "", html: `<div class="${className}">${html}</div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });

export interface MapLine {
  id: string;
  path: LatLng[];
  color?: string;
  weight?: number;
  dashed?: boolean;
  onClick?: () => void;
  endpoints?: boolean;
}

/** Leaflet map with route polylines. Fits the bounds of `fit` (or all lines) once loaded. */
export function RouteMap({
  lines = [],
  fit,
  center = YOGYA,
  zoom = 12,
  dark,
  children,
  interactive = true,
}: {
  lines?: MapLine[];
  fit?: LatLng[] | null;
  center?: [number, number];
  zoom?: number;
  dark?: boolean;
  children?: ReactNode;
  interactive?: boolean;
}) {
  return (
    <MapContainer
      center={center}
      zoom={zoom}
      zoomControl={false}
      attributionControl
      dragging={interactive}
      scrollWheelZoom={interactive}
      touchZoom={interactive}
      doubleClickZoom={interactive}
      style={{ width: "100%", height: "100%" }}
    >
      <TileLayer url={TILES} attribution={ATTRIBUTION} className={dark ? "tiles-dark" : "tiles-light"} />
      {lines.map((l) => (
        <RouteLine key={l.id} line={l} />
      ))}
      <FitBounds points={fit ?? lines.flatMap((l) => l.path)} />
      {children}
    </MapContainer>
  );
}

function RouteLine({ line }: { line: MapLine }) {
  const positions = useMemo(() => line.path.map((p) => [p[0], p[1]] as [number, number]), [line.path]);
  if (positions.length < 2) return null;
  return (
    <>
      <Polyline
        positions={positions}
        pathOptions={{ color: line.color ?? "#285E4B", weight: line.weight ?? 5, lineCap: "round", lineJoin: "round", dashArray: line.dashed ? "8 10" : undefined }}
        eventHandlers={line.onClick ? { click: line.onClick } : undefined}
      />
      {line.endpoints !== false && (
        <>
          <Marker position={positions[0]} icon={divIcon("dot-start")} interactive={false} />
          <Marker position={positions.at(-1)!} icon={divIcon("dot-end")} interactive={false} />
        </>
      )}
    </>
  );
}

function FitBounds({ points }: { points: LatLng[] }) {
  const map = useMap();
  const key = points.length ? `${points.length}:${points[0][0]}:${points.at(-1)![1]}` : "";
  useEffect(() => {
    if (points.length < 2) return;
    map.fitBounds(L.latLngBounds(points.map((p) => [p[0], p[1]] as [number, number])), { padding: [28, 28] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  return null;
}

/** Recenters the map on a point (live tracking). */
export function FollowPoint({ point }: { point: [number, number] | null }) {
  const map = useMap();
  useEffect(() => {
    if (point) map.panTo(point, { animate: true });
  }, [point, map]);
  return null;
}

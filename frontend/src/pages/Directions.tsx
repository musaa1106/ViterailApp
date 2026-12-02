import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Marker } from "react-leaflet";
import { Icon, type IconName } from "../components/Icon";
import { RouteMap, divIcon } from "../components/RouteMap";
import { ErrorBox, Loading, StatTile, Toggle } from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { duration, km } from "../lib/format";
import { useApi } from "../lib/hooks";
import type { Activity, Direction, LatLng } from "../lib/types";

interface DirectionsData {
  routeId: string;
  name: string;
  distanceKm: number;
  estDurationMin: number;
  elevationGainM: number;
  path: LatLng[];
  steps: Direction[];
  offRouteAlert: { enabled: boolean; distanceM: number; seconds: number };
}

export const MANEUVER_ICON: Record<string, IconName> = {
  start: "Navigation",
  straight: "Straight",
  continue: "Straight",
  left: "TurnLeft",
  slight_left: "TurnLeft",
  sharp_left: "TurnLeft",
  right: "TurnRight",
  slight_right: "TurnRight",
  sharp_right: "TurnRight",
  arrive: "Flag",
  finish: "Flag",
};

/** Point on the path at a given km (km markers on 05, elevation-chart marker on 04). */
export function pointAtKm(path: LatLng[], target: number): [number, number] | null {
  if (path.length < 2) return null;
  let acc = 0;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const d = haversineKm(a, b);
    if (acc + d >= target) {
      const f = d ? (target - acc) / d : 0;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
    acc += d;
  }
  return [path.at(-1)![0], path.at(-1)![1]];
}

export function haversineKm(a: LatLng, b: LatLng) {
  const R = 6371;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 05 Turn-by-Turn Directions — Mobile. */
export default function Directions() {
  const { slug } = useParams();
  const nav = useNavigate();
  const { data, error, loading, reload } = useApi<DirectionsData>(`/routes/${slug}/directions`);
  const route = useApi<{ activityType: Activity }>(`/routes/${slug}`);
  const [alertOn, setAlertOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !data)
    return (
      <div className="page">
        <Loading height={320} />
        <Loading height={200} />
      </div>
    );

  const on = alertOn ?? data.offRouteAlert.enabled;
  const markers = [1, 2, 3, 4].map((i) => Math.round((data.distanceKm * i) / 5)).filter((v, i, a) => v > 0 && a.indexOf(v) === i);

  async function begin() {
    setBusy(true);
    setErr(null);
    try {
      if (alertOn !== null && alertOn !== data!.offRouteAlert.enabled) await api("/me/preferences", { method: "PATCH", body: { offRouteAlerts: alertOn } });
      // Resume rather than duplicate if a session is already running.
      const active = await api<{ session: { id: string; routeId: string | null } | null }>("/sessions/active");
      if (active.session && active.session.routeId !== data!.routeId) await api(`/sessions/${active.session.id}/discard`, { method: "POST" });
      if (!active.session || active.session.routeId !== data!.routeId) await api("/sessions", { body: { routeId: data!.routeId, activityType: route.data?.activityType } });
      nav("/session");
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="map-box" style={{ height: 320, borderRadius: 0 }}>
        <RouteMap lines={[{ id: data.routeId, path: data.path, weight: 5 }]}>
          {markers.map((k) => {
            const p = pointAtKm(data.path, k);
            return p ? <Marker key={k} position={p} icon={divIcon("km-marker", String(k), 26)} interactive={false} /> : null;
          })}
        </RouteMap>
      </div>
      <div className="page" style={{ paddingTop: 24 }}>
        <div className="stack g8">
          <Link to={`/routes/${slug}`} className="row g6 t-label-sm c-600">
            <Icon name="Arrow" size={16} style={{ transform: "rotate(180deg)" }} /> Back to route
          </Link>
          <h1 className="t-h1">{data.name}</h1>
          <p className="t-body c-600">Preview the turns before you set off. Your position is tracked live once you begin.</p>
        </div>
        <div className="stat-grid three">
          <StatTile label="Distance" value={km(data.distanceKm)} />
          <StatTile label="Est. time" value={duration(data.estDurationMin)} />
          <StatTile label="Climb" value={`${Math.round(data.elevationGainM)} m`} />
        </div>

        <div className="card card-24" style={{ gap: 0 }}>
          <h3 className="t-h3" style={{ paddingBottom: 8 }}>
            Turn-by-turn
          </h3>
          {data.steps.map((s, i) => (
            <div key={i} className="step-row" style={i === data.steps.length - 1 ? { borderBottom: 0 } : undefined}>
              <span className="icon-circle" style={{ width: 40, height: 40, flex: "0 0 auto", ...(i === 0 ? { background: "var(--green-950)", color: "var(--neutral-0)" } : {}) }}>
                <Icon name={MANEUVER_ICON[s.maneuver] ?? "Straight"} size={18} />
              </span>
              <div className="stack g2 grow">
                <p className="t-label">{s.instruction}</p>
                {s.street && <p className="t-caption c-600">{s.street}</p>}
              </div>
              <p className="t-label-sm c-700" style={{ flex: "0 0 auto" }}>
                {s.km === 0 ? "Start" : km(s.km)}
              </p>
            </div>
          ))}
        </div>

        <div className="card" style={{ gap: 10 }}>
          <div className="row between g12">
            <div className="row g12">
              <span className="icon-circle" style={{ width: 40, height: 40 }}>
                <Icon name="Alert" size={18} />
              </span>
              <div className="stack g2">
                <p className="t-label">Off-route alert</p>
                <p className="t-caption c-600">
                  Warn me if I’m more than {data.offRouteAlert.distanceM} m off for {data.offRouteAlert.seconds} s
                </p>
              </div>
            </div>
            <Toggle on={on} onChange={setAlertOn} label="Off-route alert" />
          </div>
        </div>

        {err && (
          <div className="notice notice-error">
            <Icon name="Alert" size={16} /> {err}
          </div>
        )}
        <div className="btn-row full">
          <Link to={`/routes/${slug}`} className="btn btn-outline-light">
            Cancel
          </Link>
          <button className="btn btn-dark" onClick={begin} disabled={busy}>
            Begin session <Icon name="Arrow" size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}

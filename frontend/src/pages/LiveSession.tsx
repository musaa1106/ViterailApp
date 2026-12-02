import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Marker, Polyline } from "react-leaflet";
import { Icon } from "../components/Icon";
import { FollowPoint, RouteMap, divIcon } from "../components/RouteMap";
import { Dialog, Loading } from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { clock, km } from "../lib/format";
import type { LatLng, NavState, Session } from "../lib/types";
import { MANEUVER_ICON, haversineKm } from "./Directions";

type Pt = { lat: number; lng: number; ele?: number; t: number };
interface Live {
  distanceKm: number;
  movingTimeSec: number;
  elapsedSec: number;
  elevationGainM: number;
  navigation: NavState | null;
}

const SEND_EVERY_MS = 5000;

let ctx: AudioContext | null = null;
const audio = () => (ctx ??= new AudioContext());

/** Three short beeps, then "You're off route" spoken aloud where the browser supports it. */
function alertSound() {
  try {
    const a = audio();
    void a.resume();
    [0, 0.25, 0.5].forEach((at) => {
      const osc = a.createOscillator();
      const gain = a.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, a.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.4, a.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + at + 0.18);
      osc.connect(gain).connect(a.destination);
      osc.start(a.currentTime + at);
      osc.stop(a.currentTime + at + 0.2);
    });
  } catch {
    /* no Web Audio */
  }
  if ("speechSynthesis" in window) {
    const u = new SpeechSynthesisUtterance("You're off route. Head back to the highlighted line.");
    u.lang = "en-GB";
    setTimeout(() => speechSynthesis.speak(u), 800);
  }
}

/** 06 Live Session Tracking — Mobile (dark). Uses the phone's GPS; in development a "Simulate ride" button walks the route. */
export default function LiveSession() {
  const nav = useNavigate();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [path, setPath] = useState<LatLng[]>([]);
  const [routeName, setRouteName] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [me, setMe] = useState<[number, number] | null>(null);
  const [trail, setTrail] = useState<[number, number][]>([]);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [tick, setTick] = useState(0);
  const buffer = useRef<Pt[]>([]);
  const sending = useRef(false);
  const startedAt = useRef<number>(Date.now());

  // Load the running session and its route.
  useEffect(() => {
    api<{ session: Session | null }>("/sessions/active")
      .then(async ({ session: s }) => {
        setSession(s);
        if (!s) return;
        setPaused(s.status === "PAUSED");
        setLive({ distanceKm: s.distanceKm, movingTimeSec: s.movingTimeSec, elapsedSec: s.elapsedSec, elevationGainM: s.elevationGainM, navigation: null });
        startedAt.current = Date.now() - s.elapsedSec * 1000;
        setTrail((s.track ?? []).map((p) => [p.lat, p.lng]));
        if (s.routeId) {
          const d = await api<{ path: LatLng[]; name: string }>(`/routes/${s.routeId}/directions`);
          setPath(d.path);
          setRouteName(d.name);
        }
      })
      .catch((e) => {
        setErr(errorMessage(e));
        setSession(null);
      });
  }, []);

  const flush = useCallback(async () => {
    if (!session || sending.current || !buffer.current.length) return;
    sending.current = true;
    const points = buffer.current.splice(0, 500);
    try {
      const r = await api<Live>(`/sessions/${session.id}/points`, { body: { points } });
      setLive(r);
      setErr(null);
    } catch (e) {
      buffer.current.unshift(...points); // retry next time
      setErr(errorMessage(e));
    } finally {
      sending.current = false;
    }
  }, [session]);

  const addPoint = useCallback((p: Pt) => {
    buffer.current.push(p);
    setMe([p.lat, p.lng]);
    setTrail((t) => [...t, [p.lat, p.lng]]);
  }, []);

  // Real GPS.
  useEffect(() => {
    if (!session || paused || simulating) return;
    if (!navigator.geolocation) {
      setGpsError("This device doesn’t share its location, so we can’t track the session.");
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsError(null);
        addPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude, ele: pos.coords.altitude ?? undefined, t: pos.timestamp });
      },
      (e) => setGpsError(e.code === e.PERMISSION_DENIED ? "Location is turned off for Viterail. Allow location access to track your session." : "Waiting for a GPS signal…"),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [session, paused, simulating, addPoint]);

  // Dev-only simulation: move along the route at ~22 km/h, 5× faster than real time.
  useEffect(() => {
    if (!simulating || paused || path.length < 2) return;
    const speedMs = 6;
    const factor = 5;
    let i = 0;
    let along = 0;
    let simT = Date.now();
    if (me) {
      // Continue from the closest path point to where we are.
      let best = 0;
      path.forEach((p, j) => haversineKm(p, me) < haversineKm(path[best], me) && (best = j));
      i = best;
    }
    const timer = window.setInterval(() => {
      let step = speedMs * factor; // metres per real second
      while (i < path.length - 1 && step > 0) {
        const seg = haversineKm(path[i], path[i + 1]) * 1000;
        if (along + step < seg) {
          along += step;
          step = 0;
        } else {
          step -= seg - along;
          along = 0;
          i++;
        }
      }
      const a = path[i];
      const b = path[Math.min(i + 1, path.length - 1)];
      const seg = haversineKm(a, b) * 1000 || 1;
      const f = along / seg;
      simT += 1000 * factor;
      addPoint({ lat: a[0] + (b[0] - a[0]) * f, lng: a[1] + (b[1] - a[1]) * f, ele: a[2] !== undefined && b[2] !== undefined ? a[2] + (b[2] - a[2]) * f : undefined, t: simT });
      if (i >= path.length - 1) setSimulating(false);
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simulating, paused, path, addPoint]);

  // Send buffered points every few seconds; tick the elapsed clock every second.
  useEffect(() => {
    if (!session) return;
    const send = window.setInterval(flush, SEND_EVERY_MS);
    const t = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => {
      window.clearInterval(send);
      window.clearInterval(t);
    };
  }, [session, flush]);

  // Browsers only allow sound after a tap, so unlock audio on the first touch of this screen.
  useEffect(() => {
    const unlock = () => audio().resume().catch(() => {});
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  // Sound, voice and vibration once when the off-route alert first triggers.
  useEffect(() => {
    if (!live?.navigation?.offRoute.justTriggered) return;
    navigator.vibrate?.([200, 100, 200]);
    alertSound();
  }, [live?.navigation?.offRoute.justTriggered]);

  async function pause() {
    if (!session) return;
    await flush();
    try {
      await api(`/sessions/${session.id}/pause`, { method: "POST" });
      setPaused(true);
    } catch (e) {
      setErr(errorMessage(e));
    }
  }
  async function resume() {
    if (!session) return;
    try {
      await api(`/sessions/${session.id}/resume`, { method: "POST" });
      setPaused(false);
    } catch (e) {
      setErr(errorMessage(e));
    }
  }
  async function finish() {
    if (!session) return;
    try {
      if (paused) await api(`/sessions/${session.id}/resume`, { method: "POST" });
      await flush();
      const s = await api<Session>(`/sessions/${session.id}/finish`, { method: "POST" });
      nav(`/sessions/${s.id}`, { replace: true });
    } catch (e) {
      setErr(errorMessage(e));
    }
  }
  async function discard() {
    if (!session) return;
    try {
      await api(`/sessions/${session.id}/discard`, { method: "POST" });
      nav("/", { replace: true });
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  if (session === undefined)
    return (
      <div className="app" style={{ background: "var(--green-950)", padding: 20 }}>
        <Loading height={400} />
      </div>
    );
  if (!session)
    return (
      <div className="app" style={{ background: "var(--green-950)" }}>
        <div className="page stack g16" style={{ paddingTop: 80 }}>
          <h1 className="t-h1 c-0">No session running</h1>
          <p className="t-body c-400">Pick a route and tap “Start navigation” to begin tracking.</p>
          {err && <p className="t-caption c-warn-100">{err}</p>}
          <Link to="/explore" className="btn btn-primary btn-block">
            Find a route <Icon name="Arrow" size={18} />
          </Link>
        </div>
      </div>
    );

  const n = live?.navigation ?? null;
  const elapsed = paused ? (live?.elapsedSec ?? 0) : Math.max(live?.elapsedSec ?? 0, Math.round((Date.now() - startedAt.current) / 1000));
  void tick;
  const speed = live && live.movingTimeSec > 0 ? live.distanceKm / (live.movingTimeSec / 3600) : 0;
  const off = n?.offRoute.active;

  return (
    <div className="app" style={{ background: "var(--green-950)", minHeight: "100dvh" }}>
      <header className="row between" style={{ padding: "16px 16px 12px" }}>
        <div className="stack g2">
          <p className="row g6 t-overline c-100">
            <span style={{ width: 8, height: 8, borderRadius: 4, background: paused ? "var(--warning-100)" : "var(--green-100)" }} />
            {paused ? "Paused" : "Live session"}
          </p>
          <p className="t-label c-0">{routeName ?? "Free ride"}</p>
        </div>
        <div className="row g8">
          <button className="btn btn-outline-dark" style={{ padding: "10px 14px" }} onClick={paused ? resume : pause}>
            {paused ? "Resume" : "Pause"}
          </button>
          <button className="btn btn-primary" style={{ padding: "10px 14px" }} onClick={() => setConfirmEnd(true)}>
            End
          </button>
        </div>
      </header>

      <div className="stack g12" style={{ padding: "0 16px" }}>
        {n?.nextStep && (
          <div className="row g14" style={{ background: "var(--green-100)", borderRadius: 16, padding: "14px 16px" }}>
            <span className="icon-circle" style={{ width: 48, height: 48, background: "var(--green-950)", color: "var(--neutral-0)" }}>
              <Icon name={MANEUVER_ICON[n.nextStep.maneuver] ?? "Straight"} size={24} />
            </span>
            <div className="stack g2 grow">
              <p className="t-stat-m c-950">{n.nextStep.inM >= 1000 ? km(n.nextStep.inM / 1000) : `${Math.round(n.nextStep.inM)} m`}</p>
              <p className="t-label c-950">{n.nextStep.instruction}</p>
              {n.thenStep && <p className="t-caption c-700">Then: {n.thenStep.instruction}</p>}
            </div>
          </div>
        )}
        {off && (
          <div className="row g12" style={{ background: "var(--warning-100)", borderRadius: 14, padding: "12px 14px" }} role="alert">
            <Icon name="Alert" size={20} color="var(--warning-700)" />
            <div className="stack g2">
              <p className="t-label c-warn">You’re {Math.round(n!.offRoute.distanceM)} m off route</p>
              <p className="t-caption c-warn">{n!.offRoute.message ?? "Head back to the highlighted line to continue."}</p>
            </div>
          </div>
        )}
        {gpsError && !simulating && <p className="t-caption c-warn-100 row g8"><Icon name="Locate" size={16} /> {gpsError}</p>}
        {err && <p className="t-caption c-warn-100 row g8"><Icon name="Alert" size={16} /> {err}</p>}
      </div>

      <div className="map-box" style={{ height: 300, margin: "12px 16px", borderRadius: 20 }}>
        <RouteMap lines={path.length ? [{ id: "route", path, weight: 5, color: "#B2E3CC" }] : []} dark>
          {trail.length > 1 && <Polyline positions={trail} pathOptions={{ color: "#418B73", weight: 5 }} />}
          {me && <Marker position={me} icon={divIcon("dot-me", "", 22)} interactive={false} />}
          <FollowPoint point={me} />
        </RouteMap>
      </div>

      <div className="stack g14" style={{ padding: "4px 16px 28px" }}>
        {n && (
          <div className="stack g8">
            <div className="row between t-caption c-400">
              <span>{Math.round(n.progressPct)}% complete</span>
              <span>{km(n.remainingKm)} to go</span>
            </div>
            <div style={{ background: "var(--green-700)", borderRadius: 999, height: 8 }}>
              <div style={{ width: `${Math.min(100, n.progressPct)}%`, height: 8, borderRadius: 999, background: "var(--green-100)" }} />
            </div>
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {[
            ["Distance", km(live?.distanceKm ?? 0, 2)],
            ["Elapsed", clock(elapsed)],
            ["Avg speed", `${speed.toFixed(1)} km/h`],
            ["Climbed", `${Math.round(live?.elevationGainM ?? 0)} m`],
          ].map(([l, v]) => (
            <div key={l} className="stack g4" style={{ background: "var(--green-700)", borderRadius: 14, padding: "14px 16px" }}>
              <p className="t-caption c-100">{l}</p>
              <p className="t-stat-m c-0">{v}</p>
            </div>
          ))}
        </div>
        {import.meta.env.DEV && path.length > 1 && (
          <button className="btn btn-outline-dark btn-block" onClick={() => setSimulating((s) => !s)} disabled={paused}>
            {simulating ? "Stop simulation" : "Simulate ride (dev only)"}
          </button>
        )}
      </div>

      {paused && !confirmEnd && (
        <Dialog icon="Clock" title="Session paused">
          <p className="t-body c-600">
            {km(live?.distanceKm ?? 0, 2)} · {clock(elapsed)} so far. Your time stops while you’re paused.
          </p>
          <div className="btn-row full">
            <button className="btn btn-outline-light" onClick={() => setConfirmEnd(true)}>
              End session
            </button>
            <button className="btn btn-dark" onClick={resume}>
              Resume
            </button>
          </div>
        </Dialog>
      )}
      {confirmEnd && (
        <Dialog icon="Flag" title="End this session?" onClose={() => setConfirmEnd(false)}>
          <p className="t-body c-600">Save it to see your performance summary, or discard it if you didn’t mean to track this.</p>
          <div className="stack g10">
            <button className="btn btn-dark btn-block" onClick={finish}>
              Finish &amp; save
            </button>
            <button className="btn btn-outline-light btn-block" onClick={discard}>
              Discard
            </button>
            <button className="muted-link" onClick={() => setConfirmEnd(false)}>
              Keep going
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Marker, Polyline, useMapEvents } from "react-leaflet";
import { Icon } from "../components/Icon";
import { RouteMap, divIcon } from "../components/RouteMap";
import { Dialog, ErrorBox, Field, Loading, StatTile, Stepper, Toggle } from "../components/ui";
import { api, errorMessage, fieldError } from "../lib/api";
import { ACTIVITY_LABEL, LIGHTING_LABEL, REGENCIES, SURFACE_LABEL, TRAFFIC_LABEL, km } from "../lib/format";
import { useApi } from "../lib/hooks";
import type { Activity, LatLng, Lighting, Surface, Traffic } from "../lib/types";
import { haversineKm } from "./Directions";

interface ImportJob {
  id: string;
  method: "GPX" | "DRAWN";
  fileName: string | null;
  path: LatLng[];
  distanceKm: number;
  elevationGainM: number;
  routeId: string | null;
}

const hideKey = (id: string) => `viterail.hideEndpoints.${id}`;

/** 10a Contribute — Add your path (GPX upload or draw on the map). Also reused for "Adjust path" (?job=). */
export function ContributeStart() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const adjusting = params.get("job");
  const existing = useApi<ImportJob>(adjusting ? `/contributions/imports/${adjusting}` : null);
  const [mode, setMode] = useState<"choose" | "draw">(adjusting ? "draw" : "choose");
  const [drawn, setDrawn] = useState<LatLng[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [method, setMethod] = useState<"GPX" | "DRAWN">("GPX");
  const [picked, setPicked] = useState<File | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const points = drawn ?? existing.data?.path.map((p) => [p[0], p[1]] as LatLng) ?? [];

  async function upload(f: File | undefined) {
    if (!f) return;
    if (!/\.gpx$/i.test(f.name)) return setErr("Please choose a .gpx file exported from Strava, Garmin, Komoot or similar.");
    setBusy(true);
    setErr(null);
    const form = new FormData();
    form.append("method", "GPX");
    form.append("file", f);
    try {
      const job = await api<ImportJob>("/contributions/imports", { form });
      nav(`/contribute/${job.id}/confirm`);
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  }

  async function saveDrawn() {
    if (points.length < 2) return setErr("Tap the map at least twice to draw your route.");
    setBusy(true);
    setErr(null);
    try {
      if (adjusting) {
        await api(`/contributions/imports/${adjusting}/path`, { method: "PUT", body: { path: points } });
        nav(`/contribute/${adjusting}/confirm`);
      } else {
        const job = await api<ImportJob>("/contributions/imports", { body: { method: "DRAWN", path: points } });
        nav(`/contribute/${job.id}/confirm`);
      }
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  }

  const drawnKm = points.slice(1).reduce((s, p, i) => s + haversineKm(points[i], p), 0);

  const option = (key: "GPX" | "DRAWN", icon: "Upload" | "Pencil", title: string, text: string, badge?: string) => {
    const on = method === key;
    return (
      <button type="button" role="radio" aria-checked={on} className="card" onClick={() => setMethod(key)} style={{ textAlign: "left", cursor: "pointer", border: on ? "2px solid var(--green-950)" : "2px solid transparent", background: on ? "var(--green-100)" : "var(--neutral-0)", gap: 12 }}>
        <div className="row between">
          <span className="icon-circle" style={{ width: 40, height: 40, ...(on ? { background: "var(--green-950)", color: "var(--neutral-0)" } : {}) }}>
            <Icon name={icon} size={18} />
          </span>
          {badge && <span className="tag tag-mint">{badge}</span>}
        </div>
        <p className="t-h3">{title}</p>
        <p className="t-caption c-600">{text}</p>
        <span className="row g8 t-caption">
          <span style={{ width: 16, height: 16, borderRadius: 8, border: on ? "5px solid var(--green-950)" : "1.5px solid var(--neutral-600)", boxSizing: "border-box" }} />
          {on ? "Selected" : "Choose"}
        </span>
      </button>
    );
  };

  function next() {
    setErr(null);
    if (method === "DRAWN") return setMode("draw");
    if (picked) return upload(picked);
    file.current?.click();
  }

  return (
    <div className="page" style={{ paddingTop: 28 }}>
      <Stepper step={1} />
      <div className="stack g8">
        <p className="t-overline c-700">Contribute</p>
        <h1 className="t-h1">{adjusting ? "Adjust your path" : "How do you want to add your route?"}</h1>
        <p className="t-body c-600">{adjusting ? "Tap to add points, or undo to remove the last one." : "Upload a GPX file from your watch or app — or draw it yourself on the map."}</p>
      </div>

      {mode === "choose" ? (
        <>
          <div
            role="radiogroup"
            aria-label="How to add your route"
            className="stack g12"
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files[0];
              if (f) {
                setMethod("GPX");
                setPicked(f);
              }
            }}
            style={dragOver ? { outline: "2px dashed var(--green-500)", outlineOffset: 4, borderRadius: 16 } : undefined}
          >
            {option("GPX", "Upload", "Upload a GPX file", "Most accurate. Export it from Strava, Garmin Connect or Komoot — distance and elevation fill in automatically.", "Recommended")}
            {option("DRAWN", "Pencil", "Draw it yourself", "Click along the roads on the map to trace your route point by point.")}
          </div>
          <input
            ref={file}
            type="file"
            accept=".gpx,application/gpx+xml"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) {
                setPicked(f);
                upload(f);
              }
            }}
          />

          {method === "GPX" && picked && (
            <div className="card row g12" style={{ flexDirection: "row", alignItems: "center", padding: "12px 14px" }}>
              <span className="icon-circle" style={{ width: 44, height: 44, borderRadius: 10, flex: "0 0 auto" }}>
                {busy ? <span className="spinner" /> : <Icon name="Route" size={20} />}
              </span>
              <div className="stack g2 grow" style={{ minWidth: 0 }}>
                <p className="t-label" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {picked.name}
                </p>
                <p className="t-caption c-600">{busy ? "Reading your file…" : `${(picked.size / 1024 / 1024).toFixed(1)} MB · GPX`}</p>
              </div>
              <button type="button" className="icon-btn" aria-label="Remove file" onClick={() => setPicked(null)} disabled={busy}>
                <Icon name="Close" size={16} />
              </button>
            </div>
          )}

          <p className="row g8 t-caption c-600" style={{ alignItems: "flex-start" }}>
            <Icon name="Lock" size={14} />
            Your file is only used to trace this route. Timestamps and the first and last 200 m are hidden by default.
          </p>
          <div className="btn-row full">
            <Link to="/" className="btn btn-outline-light">
              Cancel
            </Link>
            <button className="btn btn-dark" onClick={next} disabled={busy}>
              {method === "GPX" ? (picked ? "Upload route" : "Choose file") : "Start drawing"} <Icon name="Arrow" size={18} />
            </button>
          </div>
          {!adjusting && (
            <div className="stack g12" style={{ borderTop: "1px solid var(--neutral-100)", paddingTop: 24 }}>
              <h2 className="t-h3">Other ways to help</h2>
              {(
                [
                  ["photos", "Camera", "Upload photos", "Add photos to a route's gallery."],
                  ["review", "Star", "Leave a review", "Rate a route you've done and say how it was."],
                  ["report", "Alert", "Report a condition", "Warn riders about flooding, construction or poor lighting."],
                ] as const
              ).map(([kind, icon, title, text]) => (
                <Link key={kind} to={`/contribute/${kind}`} className="card row g12" style={{ flexDirection: "row", alignItems: "center", padding: 14 }}>
                  <span className="icon-circle" style={{ width: 40, height: 40, flex: "0 0 auto" }}>
                    <Icon name={icon} size={18} />
                  </span>
                  <span className="stack g2 grow">
                    <span className="t-label">{title}</span>
                    <span className="t-caption c-600">{text}</span>
                  </span>
                  <Icon name="Arrow" size={18} />
                </Link>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          {existing.loading && <Loading height={360} />}
          {!existing.loading && (
            <div className="map-box" style={{ height: 380 }}>
              <RouteMap fit={adjusting && !drawn ? points : null}>
                <DrawLayer points={points} onAdd={(p) => setDrawn([...points, p])} />
              </RouteMap>
            </div>
          )}
          <div className="row between">
            <p className="t-label-sm">
              {points.length} point{points.length === 1 ? "" : "s"} · {km(drawnKm, 2)}
            </p>
            <div className="row g8">
              <button className="btn btn-outline-light" style={{ padding: "8px 12px" }} disabled={!points.length} onClick={() => setDrawn(points.slice(0, -1))}>
                <Icon name="Undo" size={16} /> Undo
              </button>
              <button className="btn btn-outline-light" style={{ padding: "8px 12px" }} disabled={!points.length} onClick={() => setDrawn([])}>
                Clear
              </button>
            </div>
          </div>
          <div className="btn-row full">
            <button className="btn btn-outline-light" onClick={() => (adjusting ? nav(`/contribute/${adjusting}/confirm`) : setMode("choose"))}>
              Back
            </button>
            <button className="btn btn-dark" onClick={saveDrawn} disabled={busy || points.length < 2}>
              Continue <Icon name="Arrow" size={18} />
            </button>
          </div>
        </>
      )}
      {err && (
        <div className="notice notice-error">
          <Icon name="Alert" size={16} /> {err}
        </div>
      )}
    </div>
  );
}

function DrawLayer({ points, onAdd }: { points: LatLng[]; onAdd: (p: LatLng) => void }) {
  useMapEvents({ click: (e) => onAdd([+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)]) });
  const pos = points.map((p) => [p[0], p[1]] as [number, number]);
  return (
    <>
      {pos.length > 1 && <Polyline positions={pos} pathOptions={{ color: "#285E4B", weight: 5 }} />}
      {pos[0] && <Marker position={pos[0]} icon={divIcon("dot-start", "", 14)} interactive={false} />}
      {pos.length > 1 && <Marker position={pos.at(-1)!} icon={divIcon("dot-end", "", 14)} interactive={false} />}
    </>
  );
}

/** 10c Contribute — Confirm route. */
export function ContributeConfirm() {
  const { jobId } = useParams();
  const nav = useNavigate();
  const { data: job, error, loading, reload } = useApi<ImportJob>(`/contributions/imports/${jobId}`);
  const [hide, setHide] = useState(() => sessionStorage.getItem(hideKey(jobId!)) !== "false");

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !job)
    return (
      <div className="page">
        <Loading height={380} />
      </div>
    );
  if (job.routeId)
    return (
      <div className="page">
        <p className="empty">This route has already been submitted.</p>
        <Link to="/profile?tab=contributions" className="btn btn-dark">
          View my contributions
        </Link>
      </div>
    );

  return (
    <div className="page" style={{ paddingTop: 28 }}>
      <Stepper step={2} />
      <div className="stack g8">
        <h1 className="t-h1">Confirm your route</h1>
        <p className="t-body c-600">{job.method === "GPX" ? `We read ${job.fileName ?? "your file"}. Check the line follows the streets you used.` : "Check the line follows the streets you used."}</p>
      </div>
      <div className="map-box" style={{ height: 360 }}>
        <RouteMap lines={[{ id: job.id, path: job.path, weight: 5 }]} />
      </div>
      <div className="stat-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <StatTile label="Distance" value={km(job.distanceKm)} />
        <StatTile label="Elevation gain" value={`${Math.round(job.elevationGainM)} m`} />
      </div>
      <div className="card row between g12" style={{ flexDirection: "row", alignItems: "center" }}>
        <div className="stack g2">
          <p className="t-label">Hide start and finish</p>
          <p className="t-caption c-600">Trims the first and last 200 m so nobody can see where you live.</p>
        </div>
        <Toggle
          on={hide}
          onChange={(v) => {
            setHide(v);
            sessionStorage.setItem(hideKey(job.id), String(v));
          }}
          label="Hide start and finish"
        />
      </div>
      <div className="btn-row full">
        <Link to={`/contribute?job=${job.id}`} className="btn btn-outline-light">
          <Icon name="Pencil" size={16} /> Adjust path
        </Link>
        <button className="btn btn-dark" onClick={() => nav(`/contribute/${job.id}/details`)}>
          Looks right <Icon name="Arrow" size={18} />
        </button>
      </div>
    </div>
  );
}

/** 10d Contribute — Route details. */
export function ContributeDetails() {
  const { jobId } = useParams();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [activityType, setActivity] = useState<Activity>("RUNNING");
  const [surface, setSurface] = useState<Surface>("ASPHALT");
  const [description, setDescription] = useState("");
  const [area, setArea] = useState("");
  const [regency, setRegency] = useState<(typeof REGENCIES)[number]>("Sleman");
  const [trafficDensity, setTraffic] = useState<Traffic>("LOW");
  const [lighting, setLighting] = useState<Lighting>("PARTLY_LIT");
  const [lightingNote, setLightingNote] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [missing, setMissing] = useState<Record<string, string>>({});

  async function submit(e: FormEvent) {
    e.preventDefault();
    const m: Record<string, string> = {};
    if (name.trim().length < 3) m.name = "Give the route a name (at least 3 characters).";
    if (description.trim().length < 10) m.description = "Describe the route in at least 10 characters.";
    if (area.trim().length < 2) m.area = "Say which area it's in.";
    setMissing(m);
    if (Object.keys(m).length) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ message: string }>(`/contributions/imports/${jobId}/submit`, {
        body: { name, description, activityType, surface, area, regency, trafficDensity, lighting, ...(lightingNote && { lightingNote }), hideEndpoints: sessionStorage.getItem(hideKey(jobId!)) !== "false" },
      });
      sessionStorage.removeItem(hideKey(jobId!));
      setDone(r.message);
    } catch (e2) {
      setErr(e2);
      setBusy(false);
    }
  }

  const chips = <T extends string>(options: Record<T, string>, value: T, set: (v: T) => void) => (
    <div className="row g8 wrap">
      {(Object.keys(options) as T[]).map((k) => (
        <button type="button" key={k} className={`chip ${value === k ? "selected" : ""}`} onClick={() => set(k)}>
          {options[k]}
        </button>
      ))}
    </div>
  );
  const generic = err && !["name", "area", "description"].some((f) => fieldError(err, f)) ? errorMessage(err) : null;

  return (
    <form className="page" style={{ paddingTop: 28 }} onSubmit={submit} noValidate>
      <Stepper step={3} />
      <div className="stack g8">
        <h1 className="t-h1">Route details</h1>
        <p className="t-body c-600">Help other runners and cyclists know what to expect.</p>
      </div>
      <Field label="Route name" error={missing.name ?? fieldError(err, "name")}>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Selokan Mataram Riverside Run" required minLength={3} maxLength={80} />
      </Field>
      <div className="stack g10">
        <p className="t-label-sm">Activity</p>
        {chips(ACTIVITY_LABEL, activityType, setActivity)}
      </div>
      <div className="stack g10">
        <p className="t-label-sm">Main surface</p>
        {chips(SURFACE_LABEL, surface, setSurface)}
      </div>
      <Field label="Description" error={missing.description ?? fieldError(err, "description")} helper="Shade, water stops, tricky junctions, best time of day">
        <textarea className="input" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What makes this route good?" maxLength={4000} />
      </Field>
      <div className="row g12">
        <div className="grow">
          <Field label="Area" error={missing.area ?? fieldError(err, "area")}>
            <input className="input" value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Kaliurang" required minLength={2} maxLength={60} />
          </Field>
        </div>
        <div className="grow">
          <Field label="Regency">
            <select className="input" value={regency} onChange={(e) => setRegency(e.target.value as (typeof REGENCIES)[number])}>
              {REGENCIES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </Field>
        </div>
      </div>
      <div className="stack g10">
        <p className="t-label-sm">Traffic</p>
        {chips(TRAFFIC_LABEL, trafficDensity, setTraffic)}
      </div>
      <div className="stack g10">
        <p className="t-label-sm">Lighting after dark</p>
        {chips(LIGHTING_LABEL, lighting, setLighting)}
        {lighting !== "WELL_LIT" && <input className="input" value={lightingNote} onChange={(e) => setLightingNote(e.target.value)} placeholder="e.g. No street lights between km 3 and 5" maxLength={200} aria-label="Lighting note" />}
      </div>
      {Object.keys(missing).length > 0 && (
        <div className="notice notice-error" role="alert">
          <Icon name="Alert" size={16} /> Fill in the highlighted fields to submit your route.
        </div>
      )}
      {generic && (
        <div className="notice notice-error">
          <Icon name="Alert" size={16} /> {generic}
        </div>
      )}
      <div className="btn-row full">
        <Link to={`/contribute/${jobId}/confirm`} className="btn btn-outline-light">
          Back
        </Link>
        <button className="btn btn-dark" disabled={busy}>
          Submit for review
        </button>
      </div>
      {done && (
        <Dialog icon="Check" title="Route submitted">
          <p className="t-body c-600">{done}</p>
          <button type="button" className="btn btn-dark btn-block" onClick={() => nav("/profile?tab=contributions", { replace: true })}>
            View my contributions
          </button>
        </Dialog>
      )}
    </form>
  );
}

import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Icon, type IconName } from "../components/Icon";
import { RouteMap } from "../components/RouteMap";
import { Avatar, Dialog, ErrorBox, Field, Loading, Sheet, StatTile, Stars, Tag, Toast } from "../components/ui";
import { api, errorMessage, mediaUrl } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ACTIVITY_LABEL, SURFACE_LABEL, difficulty, duration, km, shortName, timeAgo, titleCase } from "../lib/format";
import { useApi, useToast } from "../lib/hooks";
import type { Condition, RouteDetail as RouteDetailT, Surface } from "../lib/types";

const POI_ICON: Record<string, IconName> = { WATER: "Water", WARUNG: "Food", REPAIR: "Wrench", VIEWPOINT: "Sun", TOILET: "Pin", PARKING: "Pin", OTHER: "Pin" };
const POI_LABEL: Record<string, string> = { WATER: "Water station", WARUNG: "Warung", REPAIR: "Bike repair", VIEWPOINT: "Viewpoint", TOILET: "Toilet", PARKING: "Parking", OTHER: "Point of interest" };
const SURFACE_COLOR: Record<Surface, string> = { GRAVEL: "var(--green-500)", ASPHALT: "var(--green-700)", DIRT: "var(--warning-700)", MIXED: "var(--neutral-400)" };
const CONDITION_TYPES = ["SLIPPERY", "FLOODING", "LANDSLIDE", "LIGHTING", "CONSTRUCTION", "TRAFFIC", "OTHER"] as const;

/** 04 Route Detail — Mobile. */
export default function RouteDetail() {
  const { slug } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const { data: r, error, loading, reload, setData } = useApi<RouteDetailT>(`/routes/${slug}`);
  const { toast, show } = useToast();
  const [savedDialog, setSavedDialog] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [posted, setPosted] = useState(false);
  const refs = { profile: useRef<HTMLDivElement>(null), reviews: useRef<HTMLDivElement>(null), discussion: useRef<HTMLDivElement>(null), pois: useRef<HTMLDivElement>(null) };
  const [tab, setTab] = useState<keyof typeof refs>("profile");

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !r)
    return (
      <div className="page">
        <Loading height={120} />
        <Loading height={380} />
      </div>
    );

  const needLogin = () => nav(`/login?next=${encodeURIComponent(`/routes/${r.slug}`)}&to=${encodeURIComponent(r.name)}`);
  const banner = r.conditions.find((c) => c.bannerLive) ?? r.conditions[0];

  async function toggleSave() {
    if (!user) return needLogin();
    const saved = !r!.saved;
    setData({ ...r!, saved, saveCount: r!.saveCount + (saved ? 1 : -1) });
    try {
      await api(`/routes/${r!.id}/save`, { method: saved ? "POST" : "DELETE" });
      if (saved) setSavedDialog(true);
    } catch (e) {
      setData({ ...r!, saved: !saved });
      show(errorMessage(e));
    }
  }

  async function confirm(c: Condition) {
    if (!user) return needLogin();
    try {
      await api(`/conditions/${c.id}/confirm`, { method: "POST" });
      show("Thanks — your confirmation helps other riders.");
      reload();
    } catch (e) {
      show(errorMessage(e));
    }
  }

  const goTab = (t: keyof typeof refs) => {
    setTab(t);
    refs[t].current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const breakdown = Object.entries(r.surfaceBreakdown ?? { [r.surface]: 100 }).filter(([, v]) => (v ?? 0) > 0) as [Surface, number][];

  return (
    <div className="page" style={{ paddingTop: 24 }}>
      <nav className="row g8 t-caption wrap" aria-label="Breadcrumb">
        <Link to="/explore" className="c-600">
          Explore Routes
        </Link>
        <span className="c-400">/</span>
        <Link to={`/explore?view=list&regency=${encodeURIComponent(r.regency)}`} className="c-600">
          {r.regency}
        </Link>
        <span className="c-400">/</span>
        <span className="c-950">{r.name}</span>
      </nav>

      <header className="stack g12">
        <div className="row g8 wrap">
          <Tag tone="dark">{ACTIVITY_LABEL[r.activityType]}</Tag>
          <Tag tone="mint">{difficulty(r)}</Tag>
          <Tag>{breakdown.length > 1 ? breakdown.slice(0, 2).map(([s]) => SURFACE_LABEL[s]).join(" & ").replace(/ & (\w)/, (_, c: string) => ` & ${c.toLowerCase()}`) : SURFACE_LABEL[r.surface]}</Tag>
        </div>
        <h1 className="t-h1">{r.name}</h1>
        <div className="row g20 wrap t-label-sm">
          <span className="row g6">
            <Icon name="Pin" size={16} /> {r.area} · {r.regency}
          </span>
          <span className="row g6">
            <Icon name="Star" size={16} color="var(--green-700)" /> {r.rating ? `${r.rating.toFixed(1)} · ${r.reviewCount} reviews` : "No reviews yet"}
          </span>
          {r.author && (
            <span className="row g6">
              <Icon name="Users" size={16} /> Added by {shortName(r.author.name)}
            </span>
          )}
        </div>
        <div className="row g12">
          <button className="btn btn-outline-light" onClick={toggleSave} aria-pressed={r.saved}>
            {r.saved ? "Saved" : "Save route"}
          </button>
          <button className="btn btn-dark grow" onClick={() => (user ? nav(`/routes/${r.slug}/directions`) : needLogin())}>
            Start navigation <Icon name="Arrow" size={18} />
          </button>
        </div>
      </header>

      {banner && (
        <div className="stack g12" style={{ background: "var(--warning-100)", borderRadius: 14, padding: "14px 20px" }}>
          <div className="row g12" style={{ alignItems: "flex-start" }}>
            <Icon name="Alert" size={20} color="var(--warning-700)" />
            <p className="t-label c-warn">
              Latest condition report: {banner.title.toLowerCase()}
              {banner.kmStart != null ? ` (km ${banner.kmStart}${banner.kmEnd != null ? `–${banner.kmEnd}` : ""})` : ""}.
            </p>
          </div>
          <div className="row between">
            <p className="t-caption c-warn">
              {banner.user ? `${shortName(banner.user.name)} · ` : ""}
              {timeAgo(banner.createdAt)} · {banner.confirmations} confirmed
            </p>
            <button className="muted-link" style={{ color: "var(--warning-700)" }} onClick={() => confirm(banner)}>
              Still there?
            </button>
          </div>
        </div>
      )}

      <div className="tabs underline" role="tablist" style={{ position: "sticky", top: "var(--navbar-h)", background: "var(--neutral-50)", zIndex: 5 }}>
        {(
          [
            ["profile", "Route profile"],
            ["reviews", `Photos & reviews (${r.reviewCount})`],
            ["discussion", `Discussion (${r.comments.length})`],
            ["pois", `Points of interest (${r.pois.length})`],
          ] as const
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? "active" : ""}`} onClick={() => goTab(k)}>
            {l}
          </button>
        ))}
      </div>

      <div ref={refs.profile} className="stack g24" style={{ scrollMarginTop: 130 }}>
        <div className="map-box" style={{ height: 380 }}>
          <RouteMap lines={[{ id: r.id, path: r.path, weight: 5 }]} />
        </div>
        <div className="stat-grid">
          <StatTile label="Distance" value={km(r.distanceKm)} />
          <StatTile label="Elevation gain" value={`${Math.round(r.elevationGainM)} m`} />
          <StatTile label="Est. time" value={duration(r.estDurationMin)} />
          <StatTile label="Difficulty" value={difficulty(r)} />
        </div>

        <div className="card card-24">
          <div className="stack g12">
            <h3 className="t-h3">Elevation profile</h3>
            <p className="t-caption c-600">
              Highest point {r.maxElevationM != null ? `${Math.round(r.maxElevationM).toLocaleString("en-US")} m` : "—"} · Max grade {r.maxGradePct ?? 0}%
            </p>
          </div>
          <ElevationChart profile={r.elevationProfile} totalKm={r.distanceKm} />
        </div>

        <div className="card card-24">
          <h3 className="t-h3">Surface breakdown</h3>
          <div className="row" style={{ height: 12, borderRadius: 999, overflow: "hidden", gap: 2 }}>
            {breakdown.map(([s, v]) => (
              <div key={s} style={{ width: `${v}%`, height: 12, background: SURFACE_COLOR[s] }} />
            ))}
          </div>
          <div className="row g24 wrap">
            {breakdown.map(([s, v]) => (
              <span key={s} className="row g8 t-label-sm">
                <span style={{ width: 10, height: 10, borderRadius: 5, background: SURFACE_COLOR[s] }} />
                {SURFACE_LABEL[s]} {v}%
              </span>
            ))}
          </div>
        </div>

        {r.bestTime && (
          <div className="card card-24">
            <div className="row g10">
              <span className="icon-circle" style={{ width: 40, height: 40 }}>
                <Icon name="Sun" size={20} />
              </span>
              <div className="stack g2">
                <p className="t-caption c-600">Best time today</p>
                <p className="t-stat-m">
                  {r.bestTime.start} – {r.bestTime.end}
                </p>
              </div>
            </div>
            <div className="row g24 t-label-sm">
              <span>Sunrise {r.bestTime.sunrise}</span>
              <span>Sunset {r.bestTime.sunset}</span>
            </div>
            {r.bestTime.rainWarning && (
              <div className="notice notice-warning">
                <Icon name="Water" size={16} /> {r.bestTime.rainWarning}
              </div>
            )}
            {r.lightingWarning && (
              <div className="notice notice-warning">
                <Icon name="Moon" size={16} /> {r.lightingWarning}
              </div>
            )}
          </div>
        )}

        <div className="card card-24">
          <div className="row between">
            <h3 className="t-h3">Route conditions</h3>
            <button className="muted-link" onClick={() => (user ? setReportOpen(true) : needLogin())}>
              Report a condition
            </button>
          </div>
          {r.conditions.length ? (
            r.conditions.map((c) => (
              <div key={c.id} className="notice notice-warning" style={{ alignItems: "center" }}>
                <Icon name="Alert" size={18} />
                <div className="stack g2 grow">
                  <p className="t-label">{c.title}</p>
                  <p>
                    {titleCase(c.severity)} · {timeAgo(c.createdAt)} · {c.confirmations} confirmed
                  </p>
                </div>
                <button className="btn btn-outline-light" style={{ padding: "8px 12px", fontSize: 13, borderColor: "var(--warning-700)", color: "var(--warning-700)" }} onClick={() => confirm(c)}>
                  Confirm
                </button>
              </div>
            ))
          ) : (
            <p className="t-caption c-600">No active reports. Seen something on this route? Let riders know.</p>
          )}
        </div>
      </div>

      <div ref={refs.reviews} style={{ scrollMarginTop: 130 }}>
        <Reviews route={r} onChange={reload} needLogin={needLogin} show={show} />
      </div>

      <div ref={refs.pois} className="card card-24" style={{ gap: 4, scrollMarginTop: 130 }}>
        <h3 className="t-h3" style={{ paddingBottom: 8 }}>
          Points of interest
        </h3>
        {r.pois.map((p) => (
          <div key={p.id} className="poi-row">
            <span className="icon-circle" style={{ width: 36, height: 36 }}>
              <Icon name={POI_ICON[p.type] ?? "Pin"} size={18} />
            </span>
            <div className="stack g2 grow">
              <p className="t-label">{p.name}</p>
              <p className="t-caption c-600">{p.notes ?? POI_LABEL[p.type] ?? titleCase(p.type)}</p>
            </div>
            {p.kmMark != null && <p className="t-label-sm c-700">km {p.kmMark}</p>}
          </div>
        ))}
        {!r.pois.length && <p className="t-caption c-600">No points of interest added yet.</p>}
      </div>

      <div ref={refs.discussion} style={{ scrollMarginTop: 130 }}>
        <Discussion route={r} onPosted={reload} needLogin={needLogin} show={show} />
      </div>

      {savedDialog && (
        <Dialog icon="Bookmark" title="Route saved" onClose={() => setSavedDialog(false)}>
          <p className="t-body c-600">Find it in Profile → My routes. We’ll alert you when riders report new conditions on it.</p>
          <div className="btn-row full">
            <Link to="/profile?tab=routes" className="btn btn-outline-light">
              My routes
            </Link>
            <button className="btn btn-dark" onClick={() => setSavedDialog(false)}>
              Done
            </button>
          </div>
        </Dialog>
      )}
      {reportOpen && (
        <ReportConditionSheet
          routeId={r.id}
          maxKm={r.distanceKm}
          onClose={() => setReportOpen(false)}
          onDone={() => {
            setReportOpen(false);
            setPosted(true);
            reload();
          }}
        />
      )}
      {posted && (
        <Dialog icon="Check" title="Update posted" onClose={() => setPosted(false)}>
          <p className="t-body c-600">Thanks for keeping riders safe. Once a few others confirm it, a warning banner goes up on this route.</p>
          <button className="btn btn-dark btn-block" onClick={() => setPosted(false)}>
            Back to route
          </button>
        </Dialog>
      )}
      <Toast text={toast} />
    </div>
  );
}

/** SVG elevation chart with a draggable readout (km · elevation · grade). */
function ElevationChart({ profile, totalKm }: { profile: RouteDetailT["elevationProfile"]; totalKm: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (profile.length < 2) return <p className="t-caption c-600">No elevation data for this route.</p>;
  const W = 302;
  const H = 200;
  const eles = profile.map((p) => p.ele);
  const min = Math.min(...eles);
  const max = Math.max(...eles);
  const span = Math.max(1, max - min);
  const x = (k: number) => (k / Math.max(totalKm, profile.at(-1)!.km)) * W;
  const y = (e: number) => H * 0.95 - ((e - min) / span) * H * 0.8;
  const line = profile.map((p, i) => `${i ? "L" : "M"}${x(p.km).toFixed(1)} ${y(p.ele).toFixed(1)}`).join("");
  const h = hover != null ? profile[hover] : null;
  const ticks = [0, totalKm / 4, totalKm / 2, (totalKm * 3) / 4, totalKm];
  return (
    <div className="stack g12">
      <div style={{ position: "relative" }}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          style={{ width: "100%", height: 200, touchAction: "none" }}
          onPointerMove={(e) => {
            const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
            const k = ((e.clientX - rect.left) / rect.width) * totalKm;
            let best = 0;
            profile.forEach((p, i) => Math.abs(p.km - k) < Math.abs(profile[best].km - k) && (best = i));
            setHover(best);
          }}
          onPointerLeave={() => setHover(null)}
          role="img"
          aria-label={`Elevation from ${Math.round(min)} m to ${Math.round(max)} m`}
        >
          {[0.2, 0.45, 0.7, 0.95].map((f) => (
            <line key={f} x1={0} x2={W} y1={H * f} y2={H * f} stroke="#E6EEEA" strokeWidth={1} />
          ))}
          <path d={`${line}L${W} ${H}L0 ${H}Z`} fill="#B2E3CC" opacity={0.6} />
          <path d={line} fill="none" stroke="#285E4B" strokeWidth={2.5} strokeLinejoin="round" />
          {h && (
            <>
              <line x1={x(h.km)} x2={x(h.km)} y1={0} y2={H} stroke="#0C1514" strokeWidth={1.5} />
              <circle cx={x(h.km)} cy={y(h.ele)} r={5} fill="#0C1514" stroke="#fff" strokeWidth={2} />
            </>
          )}
        </svg>
        {h && (
          <span className="t-label-sm c-0" style={{ position: "absolute", top: 8, left: `min(calc(${(x(h.km) / W) * 100}% + 8px), calc(100% - 140px))`, background: "var(--green-950)", padding: "6px 10px", borderRadius: 8, whiteSpace: "nowrap" }}>
            km {h.km.toFixed(1)} · {Math.round(h.ele)} m · {Math.round(h.gradePct)}%
          </span>
        )}
      </div>
      <div className="row between t-caption c-600">
        {ticks.map((t, i) => (
          <span key={i}>{i === ticks.length - 1 ? `${totalKm.toFixed(1)} km` : `${Math.round(t)} km`}</span>
        ))}
      </div>
    </div>
  );
}

function Reviews({ route, onChange, needLogin, show }: { route: RouteDetailT; onChange: () => void; needLogin: () => void; show: (s: string) => void }) {
  const { user } = useAuth();
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const mine = route.reviews.find((rv) => rv.user.id === user?.id);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user) return needLogin();
    if (!rating) return show("Tap a star to rate the route.");
    setBusy(true);
    try {
      await api(`/routes/${route.id}/reviews`, { body: { rating, body } });
      setRating(0);
      setBody("");
      show("Review posted");
      onChange();
    } catch (err) {
      show(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    if (!user) return needLogin();
    const form = new FormData();
    [...files].slice(0, 10).forEach((f) => form.append("photos", f));
    try {
      const r = await api<{ message: string }>(`/routes/${route.id}/photos`, { form });
      show(r.message);
    } catch (err) {
      show(errorMessage(err));
    }
  }

  return (
    <div className="card card-24" style={{ gap: 18 }}>
      <div className="row between">
        <h3 className="t-h3">Photos &amp; reviews</h3>
        <span className="row g6 t-label-sm">
          <Icon name="Star" size={16} color="var(--green-700)" /> {route.rating ? `${route.rating.toFixed(1)} · ${route.reviewCount} reviews` : "No reviews"}
        </span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {route.photos.slice(0, 3).map((p, i) => (
          <PhotoTile key={p.id} url={p.url} alt={p.caption ?? `Photo by ${p.uploader.name}`} tint={i % 2 === 1} />
        ))}
        {Array.from({ length: Math.max(0, 3 - route.photos.length) }).map((_, i) => (
          <PhotoTile key={`ph${i}`} tint={(route.photos.length + i) % 2 === 1} />
        ))}
        <button className="stack center g6" style={{ height: 96, borderRadius: 12, border: "1.5px dashed var(--neutral-400)", background: "var(--neutral-0)", alignItems: "center", cursor: "pointer" }} onClick={() => (user ? file.current?.click() : needLogin())}>
          <Icon name="Upload" size={20} />
          <span className="t-caption c-700">Add photos</span>
        </button>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => upload(e.target.files)} />
      </div>
      {route.reviews.map((rv) => (
        <div key={rv.id} className="row g12" style={{ alignItems: "flex-start", borderTop: "1px solid var(--neutral-100)", paddingTop: 16 }}>
          <Avatar name={rv.user.name} url={rv.user.avatarUrl} size={36} />
          <div className="stack g6 grow">
            <div className="row g10 wrap">
              <p className="t-label">{shortName(rv.user.name)}</p>
              <Stars value={rv.rating} />
              <p className="t-caption c-600">{timeAgo(rv.createdAt)}</p>
            </div>
            {rv.body && <p className="t-body c-600">{rv.body}</p>}
          </div>
        </div>
      ))}
      <form onSubmit={submit} className="stack g12" style={{ borderTop: "1px solid var(--neutral-100)", paddingTop: 16 }}>
        <p className="t-label">{mine ? "Update your review" : "Rate this route"}</p>
        <div className="row g4">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setRating(n)} style={{ background: "none", border: 0, padding: 2, cursor: "pointer" }}>
              <Icon name="Star" size={26} color={n <= rating ? "var(--green-700)" : "var(--neutral-100)"} />
            </button>
          ))}
        </div>
        <textarea className="input" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="How was it? Surface, shade, traffic, warungs…" maxLength={2000} />
        <button className="btn btn-dark" style={{ alignSelf: "flex-start" }} disabled={busy}>
          Post review
        </button>
      </form>
    </div>
  );
}

function PhotoTile({ url, alt, tint }: { url?: string; alt?: string; tint?: boolean }) {
  const src = mediaUrl(url);
  const [broken, setBroken] = useState(false);
  return (
    <div className="stack center" style={{ height: 96, borderRadius: 12, overflow: "hidden", alignItems: "center", background: tint ? "var(--green-100)" : "var(--neutral-100)" }}>
      {src && !broken ? <img src={src} alt={alt ?? ""} onError={() => setBroken(true)} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <Icon name="Camera" size={22} />}
    </div>
  );
}

function Discussion({ route, onPosted, needLogin, show }: { route: RouteDetailT; onPosted: () => void; needLogin: () => void; show: (s: string) => void }) {
  const { user } = useAuth();
  const [text, setText] = useState("");
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!user) return needLogin();
    if (!text.trim()) return;
    try {
      await api(`/routes/${route.id}/comments`, { body: { body: text.trim() } });
      setText("");
      onPosted();
    } catch (err) {
      show(errorMessage(err));
    }
  }
  return (
    <div className="card card-24">
      <div className="row g8">
        <h3 className="t-h3">Discussion</h3>
        <Tag tone="mint">Live</Tag>
      </div>
      {route.comments.map((c) => (
        <div key={c.id} className="row g10" style={{ alignItems: "flex-start" }}>
          <Avatar name={c.user.name} url={c.user.avatarUrl} size={32} />
          <div className="stack g4 grow">
            <div className="row g8">
              <p className="t-label-sm">{shortName(c.user.name)}</p>
              <p className="t-caption c-600">{timeAgo(c.createdAt)}</p>
            </div>
            <p className="t-body c-600">{c.body}</p>
          </div>
        </div>
      ))}
      {!route.comments.length && <p className="t-caption c-600">No messages yet. Ridden it lately? Share how it was.</p>}
      <form onSubmit={send} className="row g8" style={{ border: "1.5px solid var(--neutral-100)", borderRadius: 999, padding: "4px 4px 4px 16px" }}>
        <input className="grow" value={text} onChange={(e) => setText(e.target.value)} placeholder="Share a condition update…" aria-label="Write a message" style={{ border: 0, outline: 0, background: "none", fontSize: 15, padding: "8px 0" }} maxLength={2000} />
        <button className="icon-btn" style={{ background: "var(--green-950)", color: "var(--neutral-0)" }} aria-label="Send">
          <Icon name="Send" size={18} />
        </button>
      </form>
    </div>
  );
}

function ReportConditionSheet({ routeId, maxKm, onClose, onDone }: { routeId: string; maxKm: number; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState<(typeof CONDITION_TYPES)[number]>("SLIPPERY");
  const [severity, setSeverity] = useState<"LOW" | "MEDIUM" | "HIGH" | "URGENT">("MEDIUM");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [kmStart, setKmStart] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api(`/routes/${routeId}/conditions`, {
        body: { type, severity, title: title || titleCase(type), description, ...(kmStart && { kmStart: Math.min(maxKm, Number(kmStart)) }) },
      });
      onDone();
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title="Report a condition" onClose={onClose}>
      <form onSubmit={submit} className="stack g20">
        <div className="stack g10">
          <p className="t-label-sm">What did you see?</p>
          <div className="row g8 wrap">
            {CONDITION_TYPES.map((t) => (
              <button type="button" key={t} className={`chip ${type === t ? "selected" : ""}`} onClick={() => setType(t)}>
                {titleCase(t)}
              </button>
            ))}
          </div>
        </div>
        <div className="stack g10">
          <p className="t-label-sm">How serious?</p>
          <div className="row g8 wrap">
            {(["LOW", "MEDIUM", "HIGH", "URGENT"] as const).map((s) => (
              <button type="button" key={s} className={`chip ${severity === s ? "selected" : ""}`} onClick={() => setSeverity(s)}>
                {titleCase(s)}
              </button>
            ))}
          </div>
        </div>
        <Field label="Short title">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Slippery gravel after rain" maxLength={120} />
        </Field>
        <Field label="Where on the route? (km, optional)">
          <input className="input" type="number" inputMode="decimal" min={0} max={maxKm} step={0.1} value={kmStart} onChange={(e) => setKmStart(e.target.value)} placeholder={`0 – ${maxKm}`} />
        </Field>
        <Field label="Details">
          <textarea className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Say where and when, and whether it affects runners, cyclists or both…" maxLength={2000} />
        </Field>
        {err && <p className="helper error">{err}</p>}
        <div className="btn-row">
          <button type="button" className="btn btn-outline-light" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-dark" disabled={busy}>
            Post update <Icon name="Arrow" size={18} />
          </button>
        </div>
      </form>
    </Sheet>
  );
}

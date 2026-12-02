import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon, type IconName } from "../components/Icon";
import { RouteCard } from "../components/RouteCard";
import { RouteThumb } from "../components/RouteThumb";
import { Avatar, Loading, Tag } from "../components/ui";
import { api } from "../lib/api";
import { ACTIVITY_LABEL, SURFACE_LABEL, difficulty, km, shortName, timeAgo } from "../lib/format";
import { useApi } from "../lib/hooks";
import type { RouteCardData, UserCard } from "../lib/types";

interface LandingData {
  stats: { routes: number; regencies: number; pointsOfInterest: number; liveReports: number };
  popular: RouteCardData[];
  recentActivity: { kind: string; id: string; at: string; user: UserCard; route?: { name: string; slug: string }; text: string; severity?: string }[];
}

const SHORTCUTS: { key: string; icon: IconName; title: string; text: string; query: string }[] = [
  { key: "run", icon: "Activity", title: "Running", text: "Shaded sawah paths and quiet loops for your daily run.", query: "activity=RUNNING,TRAIL_RUNNING" },
  { key: "road", icon: "Bike", title: "Road cycling", text: "Smooth asphalt and Ring Road bike lanes with lighter traffic.", query: "activity=ROAD_CYCLING" },
  { key: "trail", icon: "Mountain", title: "Trail & gravel", text: "Kaliurang climbs and Gunungkidul dirt tracks to the coast.", query: "activity=GRAVEL_CYCLING,MOUNTAIN_BIKING" },
  { key: "night", icon: "Moon", title: "Night-friendly", text: "Well-lit city routes rated safe by the community.", query: "lighting=WELL_LIT" },
];

/** 01 Landing Page — Mobile (guests). */
export default function Landing() {
  const nav = useNavigate();
  const { data } = useApi<LandingData>("/landing");
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    // "48 routes" counts on the activity shortcuts come from the live route list.
    const q: Record<string, Record<string, string>> = {
      run: { activity: "RUNNING,TRAIL_RUNNING" },
      road: { activity: "ROAD_CYCLING" },
      trail: { activity: "GRAVEL_CYCLING,MOUNTAIN_BIKING" },
    };
    Object.entries(q).forEach(([k, query]) =>
      api<{ total: number }>("/routes", { query: { ...query, limit: 1 } })
        .then((r) => setCounts((c) => ({ ...c, [k]: r.total })))
        .catch(() => {}),
    );
  }, []);

  const featured = data?.popular[0];
  const s = data?.stats;

  return (
    <>
      {/* Hero */}
      <section style={{ background: "var(--green-950)", padding: "28px 20px 32px" }} className="stack g24">
        <span className="row g8 t-caption c-100" style={{ border: "1px solid var(--green-700)", borderRadius: 999, padding: "8px 14px", alignSelf: "flex-start" }}>
          <Icon name="Pin" size={14} />
          Built for runners &amp; cyclists in Yogyakarta
        </span>
        <div className="stack g16">
          <h1 className="t-display c-0">Find safe, scenic routes to run and ride around Jogja.</h1>
          <p className="t-body-lg c-400">Explore sawah paths, Kaliurang trails and city bike lanes with elevation, surface and safety info — kept fresh by local runners and cyclists.</p>
        </div>
        <div className="stack g12">
          <Link to="/explore" className="btn btn-primary btn-block">
            Explore the map <Icon name="Arrow" size={18} />
          </Link>
          <Link to="/register" className="btn btn-outline-dark btn-block">
            Create a free account
          </Link>
        </div>
        <div className="stack g12">
          <p className="t-caption c-400">Popular right now</p>
          <div className="row g8 wrap">
            {SHORTCUTS.map((c, i) => (
              <button key={c.key} className={`chip chip-dark ${i === 0 ? "selected" : ""}`} onClick={() => nav(`/explore?${c.query}`)}>
                <Icon name={c.icon} size={16} />
                {c.title === "Night-friendly" ? "Well-lit at night" : c.title}
              </button>
            ))}
          </div>
          <p className="t-caption c-400">Looking for a specific place? Search from the bar at the top.</p>
        </div>
        {featured && (
          <Link to={`/routes/${featured.slug}`} className="stack" style={{ borderRadius: 20, overflow: "hidden", background: "var(--neutral-100)" }}>
            <div style={{ position: "relative", height: 260 }}>
              <RouteThumb path={featured.previewPath} variant="wide" />
              <div className="row g8" style={{ position: "absolute", left: 14, top: 14 }}>
                <span className="tag" style={{ background: "var(--neutral-0)", color: "var(--green-950)" }}>
                  {SURFACE_LABEL[featured.surface]}
                </span>
              </div>
              {featured.latestCondition && (
                <span className="tag tag-warning row g6" style={{ position: "absolute", right: 14, bottom: 14 }}>
                  <Icon name="Alert" size={14} />
                  {featured.latestCondition.title} · {timeAgo(featured.latestCondition.createdAt)}
                </span>
              )}
            </div>
            <div className="stack g8" style={{ background: "var(--neutral-0)", padding: 16 }}>
              <div className="row g8">
                <Tag tone="dark">{ACTIVITY_LABEL[featured.activityType]}</Tag>
                <Tag tone="mint">{difficulty(featured)}</Tag>
              </div>
              <p className="t-h3">{featured.name}</p>
              <div className="row g12 t-label-sm">
                <span className="row g6">
                  <Icon name="Route" size={16} /> {km(featured.distanceKm)}
                </span>
                <span className="row g6">
                  <Icon name="Elevation" size={16} /> {Math.round(featured.elevationGainM)} m
                </span>
                <span className="row g6">
                  <Icon name="Star" size={16} color="var(--green-700)" /> {featured.rating?.toFixed(1) ?? "New"}
                </span>
              </div>
            </div>
          </Link>
        )}
      </section>

      {/* Stats */}
      <section style={{ background: "var(--green-950)", padding: "8px 20px 36px", borderTop: "1px solid var(--green-700)" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, paddingTop: 28 }}>
          {[
            [s ? `${s.routes}` : "—", "Curated running & cycling routes"],
            [s ? `${s.regencies}` : "—", "Regencies covered across DIY"],
            [s ? `${s.pointsOfInterest}` : "—", "Water stops, warungs & repair spots"],
            ["Live", "Condition reports from the community"],
          ].map(([v, l]) => (
            <div key={l} className="stack g6">
              <p className="t-stat c-0">{v}</p>
              <p className="t-caption c-400">{l}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pick your activity */}
      <section className="page" style={{ gap: 20 }}>
        <div className="stack g8">
          <p className="t-overline c-700">Quick start</p>
          <h2 className="t-h1">Pick your activity</h2>
          <p className="t-body c-600">Jump straight into routes filtered for how you like to move.</p>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          {SHORTCUTS.map((c) => (
            <Link key={c.key} to={`/explore?${c.query}`} className="card" style={{ padding: 18, gap: 12 }}>
              <span className="icon-circle" style={{ width: 44, height: 44 }}>
                <Icon name={c.icon} size={22} />
              </span>
              <p className="t-label">{c.title}</p>
              <p className="t-caption c-600">{c.text}</p>
              <p className="row g6 t-label-sm c-700">
                {counts[c.key] !== undefined ? `${counts[c.key]} routes` : "Browse"} <Icon name="Arrow" size={14} />
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* Popular routes */}
      <section className="page" style={{ paddingTop: 0 }}>
        <div className="stack g8">
          <p className="t-overline c-700">Near you</p>
          <h2 className="t-h1">Popular routes this week</h2>
          <p className="t-body c-600">Hand-picked by local runners and cyclists, reviewed by moderators.</p>
          <Link to="/explore?view=list" className="btn btn-outline-light" style={{ alignSelf: "flex-start", marginTop: 8 }}>
            View all routes <Icon name="Arrow" size={18} />
          </Link>
        </div>
        <div className="hscroll">{data ? data.popular.map((r) => <RouteCard key={r.id} route={r} />) : <Loading height={380} />}</div>
      </section>

      {/* How it works */}
      <section style={{ background: "var(--green-950)", padding: "36px 20px" }} className="stack g24">
        <div className="stack g8">
          <p className="t-overline c-100">How it works</p>
          <h2 className="t-h1 c-0">From first search to finish line</h2>
        </div>
        {(
          [
            ["01", "Discover", "Filter by activity, distance, elevation, surface and traffic density. Browse every route on the map or as a quick list.", "Map"],
            ["02", "Navigate", "Preview turn-by-turn directions, then track your position live. Get an alert if you drift more than 50 m off route.", "Navigation"],
            ["03", "Share & stay safe", "Report flooding or construction, review routes and add warung stops so the next runner knows what to expect.", "Shield"],
          ] as const
        ).map(([n, t, d, icon]) => (
          <div key={n} className="stack g12" style={{ borderTop: "1px solid var(--green-700)", paddingTop: 20 }}>
            <div className="row between">
              <p className="t-stat c-100" style={{ fontSize: 40 }}>
                {n}
              </p>
              <span className="icon-circle" style={{ width: 40, height: 40, background: "var(--neutral-0)" }}>
                <Icon name={icon} size={18} />
              </span>
            </div>
            <p className="t-h2 c-0">{t}</p>
            <p className="t-body c-400">{d}</p>
          </div>
        ))}
      </section>

      {/* Community */}
      <section className="page">
        <div className="stack g12">
          <p className="t-overline c-700">Community</p>
          <h2 className="t-h1">Local knowledge, updated in real time</h2>
          <p className="t-body c-600">Forums for safety alerts, gear talk and meetups — plus group chats to plan your next sunrise run or ride around Jogja.</p>
          <Link to="/register" className="btn btn-dark btn-block">
            Join the community <Icon name="Arrow" size={18} />
          </Link>
          <Link to="/community" className="btn btn-outline-light btn-block">
            Browse forums
          </Link>
        </div>
        <div className="card" style={{ padding: 18 }}>
          <div className="row g8">
            <p className="t-label">Recent activity</p>
            <Tag tone="mint">Live</Tag>
          </div>
          {data?.recentActivity.map((a) => (
            <div key={`${a.kind}-${a.id}`} className="row g12" style={{ alignItems: "flex-start", borderTop: "1px solid var(--neutral-100)", paddingTop: 14 }}>
              <Avatar name={a.user.name} url={a.user.avatarUrl} size={36} />
              <div className="stack g4 grow">
                <div className="row between">
                  <p className="t-label">{shortName(a.user.name)}</p>
                  <p className="t-caption c-600">{timeAgo(a.at)}</p>
                </div>
                <p className="t-caption c-600">
                  {a.text}
                  {a.route ? ` · ${a.route.name}` : ""}
                </p>
                <Tag tone={a.kind === "condition" ? "warning" : "mint"}>{a.kind === "condition" ? "Condition report" : a.kind === "meetup" ? "Meetup" : a.kind === "review" ? "Review" : "Update"}</Tag>
              </div>
            </div>
          ))}
        </div>
        <div className="card card-mint" style={{ padding: 24 }}>
          <h2 className="t-h2">Know a hidden trail?</h2>
          <p className="t-body">Submit a route, add photos or mark a warung stop. Moderators review every submission before it goes live.</p>
          <Link to="/contribute" className="btn btn-dark" style={{ alignSelf: "flex-start" }}>
            Submit a route <Icon name="Arrow" size={18} />
          </Link>
          <Link to="/explore" className="btn btn-outline-light" style={{ alignSelf: "flex-start" }}>
            Report a condition
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer style={{ background: "var(--green-950)", padding: "32px 20px 40px" }} className="stack g24">
        <span className="logo" style={{ alignSelf: "flex-start" }}>
          LOGO
        </span>
        <p className="t-body c-400">Running and cycling routes for the Special Region of Yogyakarta.</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
          {(
            [
              ["Explore", [["Map view", "/explore?view=map"], ["Route list", "/explore?view=list"], ["Filters", "/explore?view=list"]]],
              ["Community", [["Forums", "/community"], ["Direct messages", "/messages"], ["Group rides", "/community"]]],
              ["Contribute", [["Submit a route", "/contribute"], ["Upload photos", "/explore"], ["Guidelines", "/community"]]],
              ["Account", [["Log in", "/login"], ["Sign up", "/register"], ["Settings", "/profile?tab=settings"]]],
            ] as const
          ).map(([h, links]) => (
            <div key={h} className="stack g10">
              <p className="t-label c-0">{h}</p>
              {links.map(([l, to]) => (
                <Link key={l} to={to} className="t-caption c-400">
                  {l}
                </Link>
              ))}
            </div>
          ))}
        </div>
        <p className="t-caption c-400" style={{ borderTop: "1px solid var(--green-700)", paddingTop: 20 }}>
          © {new Date().getFullYear()} Viterail · Yogyakarta, Indonesia
        </p>
      </footer>
    </>
  );
}

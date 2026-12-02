import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { RouteThumb } from "../components/RouteThumb";
import { PhotoUploadForm, ReportConditionForm, ReviewForm } from "../components/RouteForms";
import { Dialog, ErrorBox, Loading } from "../components/ui";
import { ACTIVITY_LABEL, km } from "../lib/format";
import { useApi } from "../lib/hooks";
import type { RouteCardData, RouteDetail } from "../lib/types";

const KINDS = {
  photos: { title: "Upload photos", intro: "Choose the route, then add your photos." },
  review: { title: "Leave a review", intro: "Choose a route you've done, then rate it." },
  report: { title: "Report a condition", intro: "Choose the route, then say what you saw." },
} as const;
type Kind = keyof typeof KINDS;

/** Contribute → Upload Photos / Leave Review / Report Route Condition: pick a route, then the form. */
export default function ContributeQuick() {
  const { kind: k } = useParams();
  const kind = (k && k in KINDS ? k : null) as Kind | null;
  const [params, setParams] = useSearchParams();
  const slug = params.get("route");
  const nav = useNavigate();
  const [done, setDone] = useState<string | null>(null);
  if (!kind) return <Navigate to="/contribute" replace />;
  const meta = KINDS[kind];

  return (
    <div className="page" style={{ paddingTop: 28 }}>
      <div className="stack g8">
        <Link to="/contribute" className="row g6 t-label-sm c-600">
          <Icon name="Arrow" size={16} style={{ transform: "rotate(180deg)" }} /> Contribute
        </Link>
        <h1 className="t-h1">{meta.title}</h1>
        <p className="t-body c-600">{meta.intro}</p>
      </div>
      {slug ? (
        <Chosen
          slug={slug}
          kind={kind}
          onChange={() => setParams({}, { replace: true })}
          onDone={(m) => setDone(m)}
        />
      ) : (
        <RoutePicker onPick={(s) => setParams({ route: s }, { replace: true })} />
      )}
      {done && (
        <Dialog icon="Check" title={kind === "report" ? "Report posted" : kind === "review" ? "Review saved" : "Photos sent"} onClose={() => nav("/contribute")}>
          <p className="t-body c-600">{done}</p>
          <div className="btn-row full">
            <Link to={`/routes/${slug}`} className="btn btn-outline-light">
              View route
            </Link>
            <button className="btn btn-dark" onClick={() => nav("/contribute")}>
              Done
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function RoutePicker({ onPick }: { onPick: (slug: string) => void }) {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, error, loading, reload } = useApi<{ total: number; items: RouteCardData[] }>(`/routes?limit=30&includePath=true${query ? `&q=${encodeURIComponent(query)}` : ""}`);
  return (
    <div className="stack g12">
      <div className="row g8" style={{ background: "var(--neutral-0)", border: "1px solid var(--neutral-100)", borderRadius: 999, padding: "0 16px" }}>
        <Icon name="Search" size={18} color="var(--neutral-600)" />
        <input autoFocus className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search routes by name or area" aria-label="Search routes" style={{ border: 0, outline: 0, background: "none", padding: "12px 0", fontSize: 15 }} />
      </div>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Loading height={200} />}
      {data?.items.map((r) => (
        <button key={r.id} className="card row g12" onClick={() => onPick(r.slug)} style={{ flexDirection: "row", alignItems: "center", textAlign: "left", padding: 12, cursor: "pointer" }}>
          <div style={{ width: 64, height: 52, borderRadius: 10, overflow: "hidden", flex: "0 0 auto" }}>
            <RouteThumb path={r.path ?? r.previewPath} variant="row" />
          </div>
          <span className="stack g2 grow">
            <span className="t-label">{r.name}</span>
            <span className="t-caption c-600">
              {ACTIVITY_LABEL[r.activityType]} · {km(r.distanceKm)} · {r.area}
            </span>
          </span>
          <Icon name="Arrow" size={18} />
        </button>
      ))}
      {data && !data.items.length && <p className="empty">No routes match “{query}”.</p>}
    </div>
  );
}

function Chosen({ slug, kind, onChange, onDone }: { slug: string; kind: Kind; onChange: () => void; onDone: (m: string) => void }) {
  const { data: r, error, loading, reload } = useApi<RouteDetail>(`/routes/${slug}`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !r) return <Loading height={240} />;
  return (
    <div className="stack g20">
      <div className="card row between g12" style={{ flexDirection: "row", alignItems: "center", padding: 14 }}>
        <span className="stack g2">
          <span className="t-caption c-600">Route</span>
          <span className="t-label">{r.name}</span>
        </span>
        <button className="muted-link" onClick={onChange}>
          Change
        </button>
      </div>
      {kind === "report" && <ReportConditionForm routeId={r.id} maxKm={r.distanceKm} onCancel={onChange} onDone={() => onDone("It now shows as the latest condition on the route's page, and riders who saved the route get an alert.")} />}
      {kind === "review" && <ReviewForm routeId={r.id} mine={r.myReview} onSaved={onDone} />}
      {kind === "photos" && <PhotoUploadForm routeId={r.id} onCancel={onChange} onDone={onDone} />}
    </div>
  );
}

import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { RouteMap } from "../components/RouteMap";
import { ErrorBox, Loading, StatTile, Tag, Toast } from "../components/ui";
import { ACTIVITY_LABEL, clock, km } from "../lib/format";
import { useApi, useToast } from "../lib/hooks";
import type { LatLng, Session } from "../lib/types";

/** 07 Post-Activity Summary — Mobile ("Performance summary", built from the session's own numbers). */
export default function SessionSummary() {
  const { id } = useParams();
  const { data: s, error, loading, reload } = useApi<Session>(`/sessions/${id}`);
  const { toast, show } = useToast();
  const [hover, setHover] = useState<number | null>(null);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !s)
    return (
      <div className="page">
        <Loading height={160} />
        <Loading height={300} />
      </div>
    );

  const sum = s.summary;
  const track: LatLng[] = (s.track ?? []).map((p) => [p.lat, p.lng]);
  const splits = sum?.splits ?? [];
  const maxSpeed = Math.max(1, ...splits.map((x) => x.speedKmh));
  const date = new Date(s.startedAt).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const time = new Date(s.startedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

  async function share() {
    const text = `${s!.route?.name ?? "Session"} — ${km(s!.distanceKm)} in ${clock(s!.movingTimeSec)} on Viterail`;
    try {
      if (navigator.share) await navigator.share({ title: "My Viterail session", text, url: location.href });
      else {
        await navigator.clipboard.writeText(`${text} ${location.href}`);
        show("Copied to clipboard");
      }
    } catch {
      /* cancelled */
    }
  }

  return (
    <>
      <section style={{ background: "var(--green-950)", padding: "28px 20px" }} className="stack g16">
        <div className="row g8">
          <Tag tone="mint">Completed</Tag>
          <span className="t-caption c-400">
            {date} · {time}
          </span>
        </div>
        <h1 className="t-h1 c-0">{s.route?.name ?? `${ACTIVITY_LABEL[s.activityType]} session`}</h1>
        {sum && <p className="t-body-lg c-400">{sum.headline}</p>}
      </section>

      <div className="page">
        <div className="stat-grid">
          <StatTile label="Distance" value={km(s.distanceKm, 2)} />
          <StatTile label="Moving time" value={clock(s.movingTimeSec)} />
          <StatTile label="Avg speed" value={`${(s.avgSpeedKmh ?? 0).toFixed(1)} km/h`} />
          <StatTile label="Elevation" value={`${Math.round(s.elevationGainM)} m`} />
        </div>

        {track.length > 1 && (
          <div className="map-box" style={{ height: 260 }}>
            <RouteMap lines={[{ id: s.id, path: track, weight: 5 }]} />
          </div>
        )}

        {splits.length > 0 && (
          <div className="card card-24">
            <div className="stack g4">
              <h3 className="t-h3">Speed by kilometre</h3>
              <p className="t-caption c-600">{hover != null ? `km ${splits[hover].km} · ${splits[hover].speedKmh.toFixed(1)} km/h${splits[hover].gradePct != null ? ` · ${Math.round(splits[hover].gradePct!)}% grade` : ""}` : "Tap a bar for details"}</p>
            </div>
            <div className="row g4" style={{ alignItems: "flex-end", height: 120 }}>
              {splits.map((x, i) => {
                const hard = sum?.hardest && x.km > sum.hardest.fromKm && x.km <= sum.hardest.toKm;
                return (
                  <button
                    key={x.km}
                    aria-label={`km ${x.km}: ${x.speedKmh.toFixed(1)} km/h`}
                    onClick={() => setHover(i)}
                    onPointerEnter={() => setHover(i)}
                    style={{ flex: 1, border: 0, padding: 0, cursor: "pointer", borderRadius: 4, height: `${Math.max(6, (x.speedKmh / maxSpeed) * 100)}%`, background: hover === i ? "var(--green-950)" : hard ? "var(--warning-700)" : "var(--green-500)" }}
                  />
                );
              })}
            </div>
            <div className="row between t-caption c-600">
              <span>km 1</span>
              <span>km {splits.at(-1)!.km}</span>
            </div>
          </div>
        )}

        {sum && (
          <div className="card card-24">
            <div className="row g8">
              <h3 className="t-h3">Performance summary</h3>
            </div>
            {(
              [
                ["Mountain", "Hardest section", sum.hardestSection],
                ["Activity", `Pace consistency · ${sum.consistencyPct}%`, sum.paceConsistency],
                ["Arrow", "Next time", sum.nextTime],
              ] as const
            ).map(([icon, title, text]) => (
              <div key={title} className="row g12" style={{ alignItems: "flex-start" }}>
                <span className="icon-circle" style={{ width: 36, height: 36, flex: "0 0 auto" }}>
                  <Icon name={icon} size={18} />
                </span>
                <div className="stack g2">
                  <p className="t-label">{title}</p>
                  <p className="t-body c-600">{text.replace(/^(Hardest section|Pace consistency|Next time)\s*[:—-]\s*/i, "").replace(/^./, (c) => c.toUpperCase())}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="btn-row full">
          <button className="btn btn-outline-light" onClick={share}>
            Share
          </button>
          <Link to="/profile?tab=history" className="btn btn-dark">
            Done <Icon name="Check" size={18} />
          </Link>
        </div>
        {s.route && (
          <Link to={`/routes/${s.route.slug}`} className="muted-link" style={{ alignSelf: "center" }}>
            Review this route
          </Link>
        )}
      </div>
      <Toast text={toast} />
    </>
  );
}

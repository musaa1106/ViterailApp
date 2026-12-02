import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { RouteMap } from "../components/RouteMap";
import { Avatar, CardHeader, ErrorBox, Loading, SectionTitle, Sheet, StatTile, Tabs, Tag, Toast } from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { ACTIVITY_LABEL, SURFACE_LABEL, hhmm, km, shortName, timeAgo, titleCase } from "../lib/format";
import { useApi, useToast } from "../lib/hooks";
import type { QueueItem, RouteDetail, UserCard } from "../lib/types";

const PRIORITY_TONE = { URGENT: "dark", HIGH: "warning", MEDIUM: "mint", LOW: "neutral" } as const;
const KIND_ICON = { ROUTE: "Route", REPORT: "Flag", CONDITION: "Alert", PHOTO: "Camera" } as const;

interface Dashboard {
  me: { onShift: boolean; shiftEndsAt: string | null; reviewedToday: number };
  moderatorsOnShift: number;
  escalationsWaiting: number;
  urgent: QueueItem[];
  cards: {
    pendingRoutes: { count: number; drawn: number; gpx: number };
    openReports: { count: number; highPriority: number };
    activeSafetyIssues: { count: number; urgent: number; bannersLive: number };
    avgResponseMin: number;
    responseTargetMin: number;
    resolvedThisWeek: number;
  };
  queue: { total: number; items: QueueItem[] };
  communityHealth: { score: number; label: string; activeMembers: number; newMembers: number; postsThisWeek: number; reportsPer1kPosts: number; reportsVsResolved: { day: string; reported: number; resolved: number }[] };
  reportsByReason: { total: number; resolvedWithin24hPct: number; items: { reason: string; count: number; pct: number }[] };
  activityLog: { id: string; summary: string; createdAt: string }[];
  team: { user: UserCard; endsAt: string | null; reviewedToday: number }[];
  escalations: { id: string; action: string; reason: string; targetUser: UserCard; raisedBy: UserCard; createdAt: string }[];
  responseTargets: { urgentSafetyMin: number; reportsHours: number; routesAndPhotosHours: number };
}

/** 14 Moderator Dashboard — Mobile. */
export function ModDashboard() {
  const { data: d, error, loading, reload } = useApi<Dashboard>("/mod/dashboard");
  const { toast, show } = useToast();
  const [open, setOpen] = useState<QueueItem | null>(null);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !d)
    return (
      <div className="page">
        <Loading height={160} />
        <Loading height={300} />
      </div>
    );

  async function decide(id: string, approve: boolean) {
    try {
      await api(`/mod/escalations/${id}/decide`, { body: { approve } });
      show(approve ? "Escalation approved" : "Escalation declined");
      reload();
    } catch (e) {
      show(errorMessage(e));
    }
  }

  const c = d.cards;
  const maxBar = Math.max(1, ...d.communityHealth.reportsVsResolved.flatMap((x) => [x.reported, x.resolved]));

  return (
    <>
      <section style={{ background: "var(--green-950)", padding: "28px 20px" }} className="stack g16">
        <p className="t-overline c-100">Moderation</p>
        <h1 className="t-h1 c-0">Moderator dashboard</h1>
        <p className="t-body c-400">
          {d.me.onShift ? `On shift${d.me.shiftEndsAt ? ` until ${hhmm(d.me.shiftEndsAt)}` : ""}` : "Off shift"} · {d.moderatorsOnShift} moderators on shift · you’ve reviewed {d.me.reviewedToday} today
        </p>
        <Link to="/mod/queue" className="btn btn-primary btn-block">
          Open review queue ({d.queue.total}) <Icon name="Arrow" size={18} />
        </Link>
      </section>

      <div className="page">
        {d.urgent.length > 0 && (
          <section className="stack g10">
            {d.urgent.map((u) => (
              <button key={u.id} className="notice notice-warning" style={{ textAlign: "left", cursor: "pointer", border: 0, width: "100%" }} onClick={() => setOpen(u)}>
                <Icon name="Alert" size={18} />
                <div className="stack g2 grow">
                  <p className="t-label">Urgent · {u.title}</p>
                  <p>
                    {u.subtitle} · {timeAgo(u.createdAt)} · target {d.responseTargets.urgentSafetyMin} min
                  </p>
                </div>
              </button>
            ))}
          </section>
        )}

        <div className="stat-grid">
          <StatTile label={`Pending routes · ${c.pendingRoutes.gpx} GPX, ${c.pendingRoutes.drawn} drawn`} value={c.pendingRoutes.count} />
          <StatTile label={`Open reports · ${c.openReports.highPriority} high`} value={c.openReports.count} />
          <StatTile label={`Safety issues · ${c.activeSafetyIssues.bannersLive} banners live`} value={c.activeSafetyIssues.count} />
          <StatTile label={`Avg response · target ${Math.round(c.responseTargetMin / 60)} h`} value={`${Math.floor(c.avgResponseMin / 60)}h ${c.avgResponseMin % 60}m`} />
        </div>

        <section className="card">
          <CardHeader title="Review queue" action={<Link to="/mod/queue" className="muted-link">See all {d.queue.total}</Link>} />
          {d.queue.items.slice(0, 5).map((q) => (
            <QueueRow key={`${q.kind}${q.id}`} item={q} onClick={() => setOpen(q)} />
          ))}
          {!d.queue.items.length && <p className="t-caption c-600">The queue is clear. Nice work.</p>}
        </section>

        {d.escalations.length > 0 && (
          <section className="card">
            <CardHeader title={`Escalations (${d.escalationsWaiting})`} />
            {d.escalations.map((e) => (
              <div key={e.id} className="stack g10" style={{ borderTop: "1px solid var(--neutral-100)", paddingTop: 12 }}>
                <div className="row g10">
                  <Avatar name={e.targetUser.name} url={e.targetUser.avatarUrl} size={32} />
                  <div className="stack g2">
                    <p className="t-label">
                      {titleCase(e.action)} @{e.targetUser.handle}
                    </p>
                    <p className="t-caption c-600">
                      Raised by {shortName(e.raisedBy.name)} · {timeAgo(e.createdAt)}
                    </p>
                  </div>
                </div>
                <p className="t-body c-600">{e.reason}</p>
                <div className="btn-row">
                  <button className="btn btn-outline-light" onClick={() => decide(e.id, false)}>
                    Decline
                  </button>
                  <button className="btn btn-dark" onClick={() => decide(e.id, true)}>
                    Approve
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        <section className="card">
          <CardHeader title="Community health" />
          <div className="row g12" style={{ alignItems: "baseline" }}>
            <p className="t-stat">{d.communityHealth.score}</p>
            <Tag tone={d.communityHealth.score >= 70 ? "mint" : "warning"}>{d.communityHealth.label}</Tag>
          </div>
          <div className="row between t-caption c-600 wrap g8">
            <span>{d.communityHealth.activeMembers} active</span>
            <span>{d.communityHealth.newMembers} new</span>
            <span>{d.communityHealth.postsThisWeek} posts this week</span>
          </div>
          <p className="t-label-sm" style={{ paddingTop: 8 }}>
            Reports vs resolved (7 days)
          </p>
          <div className="row between" style={{ alignItems: "flex-end", height: 90 }}>
            {d.communityHealth.reportsVsResolved.map((x) => (
              <div key={x.day} className="stack g4" style={{ alignItems: "center" }}>
                <div className="row g2" style={{ alignItems: "flex-end", height: 64 }}>
                  <div title={`${x.reported} reported`} style={{ width: 10, borderRadius: 3, height: `${(x.reported / maxBar) * 100}%`, background: "var(--warning-700)" }} />
                  <div title={`${x.resolved} resolved`} style={{ width: 10, borderRadius: 3, height: `${(x.resolved / maxBar) * 100}%`, background: "var(--green-500)" }} />
                </div>
                <p className="t-caption c-600">{x.day}</p>
              </div>
            ))}
          </div>
          <div className="row g16 t-caption c-600">
            <span className="row g6">
              <span style={{ width: 10, height: 10, borderRadius: 3, background: "var(--warning-700)" }} /> Reported
            </span>
            <span className="row g6">
              <span style={{ width: 10, height: 10, borderRadius: 3, background: "var(--green-500)" }} /> Resolved
            </span>
          </div>
        </section>

        <section className="card">
          <CardHeader title="Reports by reason" />
          <p className="t-caption c-600">
            {d.reportsByReason.total} reports · {d.reportsByReason.resolvedWithin24hPct}% resolved within 24 h
          </p>
          {d.reportsByReason.items.map((r) => (
            <div key={r.reason} className="stack g4">
              <div className="row between t-label-sm">
                <span>{titleCase(r.reason)}</span>
                <span className="c-600">
                  {r.count} · {r.pct}%
                </span>
              </div>
              <div style={{ background: "var(--neutral-100)", borderRadius: 999, height: 8 }}>
                <div style={{ width: `${r.pct}%`, height: 8, borderRadius: 999, background: "var(--green-700)" }} />
              </div>
            </div>
          ))}
        </section>

        <section className="card">
          <CardHeader title="On shift" />
          {d.team.map((t) => (
            <div key={t.user.id} className="row g12">
              <Avatar name={t.user.name} url={t.user.avatarUrl} size={32} />
              <p className="t-label grow">{shortName(t.user.name)}</p>
              <p className="t-caption c-600">
                {t.reviewedToday} reviewed{t.endsAt ? ` · until ${hhmm(t.endsAt)}` : ""}
              </p>
            </div>
          ))}
        </section>

        <section className="section">
          <SectionTitle title="Activity log" />
          {d.activityLog.slice(0, 8).map((a) => (
            <div key={a.id} className="row g10" style={{ alignItems: "flex-start" }}>
              <span style={{ width: 8, height: 8, borderRadius: 4, background: "var(--green-500)", marginTop: 6, flex: "0 0 auto" }} />
              <div className="stack g2">
                <p className="t-body">{a.summary}</p>
                <p className="t-caption c-600">{timeAgo(a.createdAt)}</p>
              </div>
            </div>
          ))}
        </section>
      </div>
      {open && (
        <ReviewSheet
          item={open}
          onClose={() => setOpen(null)}
          onDone={(msg) => {
            setOpen(null);
            show(msg);
            reload();
          }}
        />
      )}
      <Toast text={toast} />
    </>
  );
}

function QueueRow({ item, onClick }: { item: QueueItem; onClick: () => void }) {
  return (
    <button className="row g12" onClick={onClick} style={{ border: 0, background: "none", padding: "10px 0", borderTop: "1px solid var(--neutral-100)", textAlign: "left", cursor: "pointer", width: "100%" }}>
      <span className="icon-circle" style={{ width: 40, height: 40, flex: "0 0 auto" }}>
        <Icon name={KIND_ICON[item.kind]} size={18} />
      </span>
      <div className="stack g4 grow">
        <p className="t-label">{item.title}</p>
        <p className="t-caption c-600">
          {item.subtitle} · {timeAgo(item.createdAt)}
        </p>
      </div>
      <Tag tone={PRIORITY_TONE[item.priority]}>{titleCase(item.priority)}</Tag>
    </button>
  );
}

/** 13 Route Review Queue — Mobile. */
export function ModQueue() {
  const [params, setParams] = useSearchParams();
  const kind = (params.get("kind") ?? "ALL") as "ALL" | QueueItem["kind"];
  const { data, error, loading, reload } = useApi<{ total: number; items: QueueItem[] }>(`/mod/queue${kind === "ALL" ? "" : `?kind=${kind}`}`);
  const [open, setOpen] = useState<QueueItem | null>(null);
  const { toast, show } = useToast();
  return (
    <div className="page" style={{ paddingTop: 28 }}>
      <Link to="/mod" className="row g6 t-label-sm c-600">
        <Icon name="Arrow" size={16} style={{ transform: "rotate(180deg)" }} /> Dashboard
      </Link>
      <div className="stack g8">
        <h1 className="t-h1">Review queue</h1>
        <p className="t-body c-600">{data ? `${data.total} item${data.total === 1 ? "" : "s"} waiting, most urgent first.` : "Loading…"}</p>
      </div>
      <div style={{ overflowX: "auto", scrollbarWidth: "none" }}>
        <Tabs
          tabs={[
            { value: "ALL", label: "All" },
            { value: "ROUTE", label: "Routes" },
            { value: "CONDITION", label: "Hazards" },
            { value: "REPORT", label: "Reports" },
            { value: "PHOTO", label: "Photos" },
          ]}
          value={kind}
          onChange={(k) => setParams(k === "ALL" ? {} : { kind: k }, { replace: true })}
        />
      </div>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Loading height={240} />}
      <div className="card" style={{ gap: 0, paddingTop: 6, paddingBottom: 6 }}>
        {data?.items.map((q) => (
          <QueueRow key={`${q.kind}${q.id}`} item={q} onClick={() => setOpen(q)} />
        ))}
        {data && !data.items.length && <p className="empty">Nothing waiting here.</p>}
      </div>
      {open && (
        <ReviewSheet
          item={open}
          onClose={() => setOpen(null)}
          onDone={(msg) => {
            setOpen(null);
            show(msg);
            reload();
          }}
        />
      )}
      <Toast text={toast} />
    </div>
  );
}

/** Review an item: route approve/reject, hazard verify, report resolve, photo approve/reject. */
function ReviewSheet({ item, onClose, onDone }: { item: QueueItem; onClose: () => void; onDone: (msg: string) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const route = useApi<RouteDetail & { firstSubmission: boolean }>(item.kind === "ROUTE" ? `/mod/routes/${item.id}` : null);

  async function run(path: string, body: object | undefined, msg: string, method: "POST" | "PATCH" = "POST") {
    setBusy(true);
    setErr(null);
    try {
      await api(path, { method, body: body ?? {} });
      onDone(msg);
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  }

  const r = route.data;
  return (
    <Sheet title={item.kind === "ROUTE" ? "Review route" : item.kind === "CONDITION" ? "Hazard report" : item.kind === "REPORT" ? "User report" : "Photo"} onClose={onClose}>
      <div className="stack g6">
        <div className="row g8">
          <Tag tone={PRIORITY_TONE[item.priority]}>{titleCase(item.priority)}</Tag>
          <span className="t-caption c-600">{timeAgo(item.createdAt)}</span>
        </div>
        <p className="t-h3">{item.title}</p>
        <p className="t-caption c-600">{item.subtitle}</p>
      </div>

      {item.kind === "ROUTE" && (
        <>
          {route.loading && <Loading height={200} />}
          {r && (
            <>
              <div className="map-box" style={{ height: 220 }}>
                <RouteMap lines={[{ id: r.id, path: r.path, weight: 5 }]} />
              </div>
              <div className="row g8 wrap">
                <Tag tone="dark">{ACTIVITY_LABEL[r.activityType]}</Tag>
                <Tag>{SURFACE_LABEL[r.surface]}</Tag>
                <Tag tone="mint">
                  {km(r.distanceKm)} · {Math.round(r.elevationGainM)} m
                </Tag>
                {r.firstSubmission && <Tag tone="warning">First submission</Tag>}
              </div>
              <p className="t-caption c-600">
                {r.area} · {r.regency}
                {r.author ? ` · by ${r.author.name}` : ""}
              </p>
              {r.description && <p className="t-body c-600">{r.description}</p>}
              {r.photos.length > 0 && <p className="t-caption c-600">{r.photos.length} photo(s) attached</p>}
            </>
          )}
          {!rejecting ? (
            <div className="btn-row">
              <button className="btn btn-outline-light" onClick={() => setRejecting(true)} disabled={busy}>
                Request changes
              </button>
              <button className="btn btn-dark" onClick={() => run(`/mod/routes/${item.id}/approve`, undefined, "Route approved and published")} disabled={busy}>
                Approve
              </button>
            </div>
          ) : (
            <div className="stack g10">
              <textarea className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Tell the contributor what to fix (at least 10 characters)" aria-label="Reason" autoFocus />
              <div className="btn-row">
                <button className="btn btn-outline-light" onClick={() => setRejecting(false)}>
                  Back
                </button>
                <button className="btn btn-dark" disabled={busy || reason.trim().length < 10} onClick={() => run(`/mod/routes/${item.id}/reject`, { reason }, "Sent back to the contributor")}>
                  Send note
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {item.kind === "CONDITION" && (
        <div className="stack g10">
          <button className="btn btn-dark btn-block" disabled={busy} onClick={() => run(`/mod/conditions/${item.id}/verify`, undefined, "Verified — warning banner is live")}>
            <Icon name="Check" size={16} /> Verify &amp; show banner
          </button>
          <button className="btn btn-outline-light btn-block" disabled={busy} onClick={() => run(`/mod/conditions/${item.id}`, { bannerLive: false }, "Banner removed", "PATCH")}>
            Hide banner
          </button>
        </div>
      )}

      {item.kind === "REPORT" && (
        <div className="stack g10">
          <button className="btn btn-dark btn-block" disabled={busy} onClick={() => run(`/mod/reports/${item.id}/resolve`, { action: "REMOVE_CONTENT" }, "Content removed")}>
            Remove content
          </button>
          <button className="btn btn-outline-light btn-block" disabled={busy} onClick={() => run(`/mod/reports/${item.id}/resolve`, { action: "WARN_USER" }, "User warned")}>
            Warn user
          </button>
          <button className="btn btn-outline-light btn-block" disabled={busy} onClick={() => run(`/mod/reports/${item.id}/resolve`, { action: "DISMISS" }, "Report dismissed")}>
            Dismiss
          </button>
        </div>
      )}

      {item.kind === "PHOTO" && (
        <div className="btn-row">
          <button className="btn btn-outline-light" disabled={busy} onClick={() => run(`/mod/photos/${item.id}/reject`, undefined, "Photo rejected")}>
            Reject
          </button>
          <button className="btn btn-dark" disabled={busy} onClick={() => run(`/mod/photos/${item.id}/approve`, undefined, "Photo approved")}>
            Approve
          </button>
        </div>
      )}
      {err && <p className="helper error">{err}</p>}
    </Sheet>
  );
}


import { useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { RouteRow } from "../components/RouteCard";
import { Avatar, ErrorBox, Field, Loading, Sheet, Stars, Tabs, Tag, Toast, Toggle } from "../components/ui";
import { api, errorMessage, fieldError, mediaUrl } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ACTIVITY_LABEL, POI_LABEL, REGENCIES, clock, km, timeAgo } from "../lib/format";
import { useApi, useToast } from "../lib/hooks";
import type { Activity, Me, RouteCardData, Session } from "../lib/types";

type Tab = "contributions" | "routes" | "history" | "settings";
interface Contribution {
  id: string;
  slug: string;
  name: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "DRAFT";
  source: string;
  activityType: Activity;
  distanceKm: number;
  createdAt: string;
  reviewedAt: string | null;
  moderatorNote: string | null;
  viewCount: number;
}

const STATUS_TAG: Record<Contribution["status"], { label: string; tone: "mint" | "warning" | "neutral" | "dark" }> = {
  APPROVED: { label: "Approved", tone: "mint" },
  PENDING: { label: "Pending review", tone: "warning" },
  REJECTED: { label: "Needs changes", tone: "dark" },
  DRAFT: { label: "Draft", tone: "neutral" },
};

/** 11 User Profile — Mobile. */
export default function Profile() {
  const { user, setUser } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "contributions";
  const me = useApi<{ user: Me; stats: { savedRoutes: number; contributions: number; sessions: number; totalDistanceKm: number } }>("/me");
  const [editOpen, setEditOpen] = useState(false);
  const { toast, show } = useToast();
  const avatarInput = useRef<HTMLInputElement>(null);

  if (me.error) return <ErrorBox error={me.error} onRetry={me.reload} />;
  const u = me.data?.user ?? user;
  if (!u) return <Loading height={300} />;
  const st = me.data?.stats;

  async function uploadAvatar(f: File | undefined) {
    if (!f) return;
    const form = new FormData();
    form.append("avatar", f);
    try {
      const r = await api<{ user: Me }>("/me/avatar", { form });
      setUser(r.user);
      me.reload();
      show("Profile photo updated");
    } catch (e) {
      show(errorMessage(e));
    }
  }

  return (
    <>
      <section style={{ background: "var(--green-950)", padding: "28px 20px" }} className="stack g16">
        <div className="row g16">
          <button onClick={() => avatarInput.current?.click()} aria-label="Change profile photo" style={{ position: "relative", border: 0, background: "none", padding: 0, cursor: "pointer" }}>
            <Avatar name={u.name} url={u.avatarUrl} size={72} />
            <span className="icon-circle" style={{ position: "absolute", right: -2, bottom: -2, width: 26, height: 26, background: "var(--neutral-0)" }}>
              <Icon name="Camera" size={14} />
            </span>
          </button>
          <input ref={avatarInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => uploadAvatar(e.target.files?.[0])} />
          <div className="stack g4">
            <h1 className="t-h2 c-0">{u.name}</h1>
            <p className="t-caption c-400">
              @{u.handle} · {u.regency ?? "Yogyakarta"} · joined {new Date(u.createdAt).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}
            </p>
            <div className="row g6 wrap">
              {u.role !== "MEMBER" && <Tag tone="mint">{u.role === "ADMIN" ? "Admin" : "Moderator"}</Tag>}
              {u.activities.map((a) => (
                <span key={a} className="tag" style={{ background: "var(--green-700)", color: "var(--neutral-0)" }}>
                  {ACTIVITY_LABEL[a]}
                </span>
              ))}
            </div>
          </div>
        </div>
        {u.bio && <p className="t-body c-400">{u.bio}</p>}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
          {[
            [st ? km(st.totalDistanceKm, 0) : "—", "Total"],
            [st?.sessions ?? "—", "Sessions"],
            [st?.contributions ?? "—", "Routes added"],
            [st?.savedRoutes ?? "—", "Saved"],
          ].map(([v, l]) => (
            <div key={String(l)} className="stack g2" style={{ background: "var(--green-700)", borderRadius: 12, padding: "10px 10px" }}>
              <p className="t-label c-0">{v}</p>
              <p className="t-caption c-100" style={{ fontSize: 11 }}>
                {l}
              </p>
            </div>
          ))}
        </div>
        <button className="btn btn-outline-dark btn-block" onClick={() => setEditOpen(true)}>
          <Icon name="Pencil" size={16} /> Edit profile
        </button>
      </section>

      <div className="page" style={{ paddingTop: 16 }}>
        <div style={{ overflowX: "auto", scrollbarWidth: "none" }}>
          <Tabs
            underline
            tabs={[
              { value: "contributions", label: "Contributions" },
              { value: "routes", label: "Saved" },
              { value: "history", label: "History" },
              { value: "settings", label: "Settings" },
            ]}
            value={tab}
            onChange={(t) => setParams(t === "contributions" ? {} : { tab: t }, { replace: true })}
          />
        </div>
        {tab === "contributions" && <Contributions />}
        {tab === "routes" && <Saved />}
        {tab === "history" && <History />}
        {tab === "settings" && <Settings me={u} onSaved={(m) => setUser(m)} show={show} />}
      </div>

      {editOpen && (
        <EditProfile
          me={u}
          onClose={() => setEditOpen(false)}
          onSaved={(m) => {
            setUser(m);
            me.reload();
            setEditOpen(false);
            show("Profile saved");
          }}
        />
      )}
      <Toast text={toast} />
    </>
  );
}

type RouteRef = { id: string; name: string; slug: string };
interface MyContributions {
  counts: Record<string, number>;
  items: Contribution[];
  reviews: { id: string; rating: number; body: string; updatedAt: string; route: RouteRef }[];
  photos: { id: string; url: string; status: "PENDING" | "APPROVED" | "REJECTED"; createdAt: string; route: RouteRef; poi: { id: string; name: string } | null; reviewId: string | null }[];
  pois: { id: string; name: string; type: string; kmMark: number | null; createdAt: string; route: RouteRef }[];
}

const PHOTO_STATUS = { PENDING: "Awaiting approval", APPROVED: "Approved", REJECTED: "Not approved" } as const;

function Contributions() {
  const { data, error, loading, reload } = useApi<MyContributions>("/me/contributions");
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !data) return <Loading height={200} />;
  return (
    <div className="stack g12">
      <div className="row g8 wrap">
        <Tag tone="mint">{data.counts.approved} approved</Tag>
        <Tag tone="warning">{data.counts.pending} pending</Tag>
        {data.counts.rejected > 0 && <Tag tone="dark">{data.counts.rejected} need changes</Tag>}
      </div>
      {data.items.map((c) => (
        <div key={c.id} className="stack g8">
          <RouteRow
            route={{ name: c.name, slug: c.slug }}
            to={c.status === "APPROVED" ? `/routes/${c.slug}` : "#"}
            meta={`${ACTIVITY_LABEL[c.activityType]} · ${km(c.distanceKm)} · submitted ${timeAgo(c.createdAt).toLowerCase()}${c.status === "APPROVED" ? ` · ${c.viewCount} views` : ""}`}
            tag={STATUS_TAG[c.status]}
          />
          {c.moderatorNote && (
            <div className="notice notice-warning" style={{ alignItems: "flex-start" }}>
              <Icon name="Shield" size={16} />
              <div className="stack g2">
                <p className="t-label">Moderator note</p>
                <p>{c.moderatorNote}</p>
              </div>
            </div>
          )}
        </div>
      ))}
      {!data.items.length && <p className="empty">You haven’t added any routes yet.</p>}
      <Link to="/contribute" className="btn btn-dark btn-block">
        <Icon name="Plus" size={16} /> Add a route
      </Link>

      {data.reviews.length > 0 && (
        <div className="stack g8" style={{ paddingTop: 12 }}>
          <h3 className="t-h3">Reviews ({data.reviews.length})</h3>
          {data.reviews.map((rv) => (
            <Link key={rv.id} to={`/routes/${rv.route.slug}`} className="card" style={{ padding: 14, gap: 6 }}>
              <span className="row between g8">
                <span className="t-label">{rv.route.name}</span>
                <Stars value={rv.rating} />
              </span>
              {rv.body && <span className="t-caption c-600">{rv.body}</span>}
              <span className="t-caption c-600">{timeAgo(rv.updatedAt)}</span>
            </Link>
          ))}
        </div>
      )}

      {data.photos.length > 0 && (
        <div className="stack g8" style={{ paddingTop: 12 }}>
          <h3 className="t-h3">Photos ({data.photos.length})</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
            {data.photos.map((ph) => (
              <Link key={ph.id} to={`/routes/${ph.route.slug}`} className="stack g4" title={ph.poi ? `${ph.poi.name} · ${ph.route.name}` : ph.route.name}>
                <ContribPhoto url={ph.url} />
                <span className="t-caption c-600" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {ph.poi ? ph.poi.name : ph.route.name}
                </span>
                <Tag tone={ph.status === "APPROVED" ? "mint" : ph.status === "PENDING" ? "warning" : "dark"}>{PHOTO_STATUS[ph.status]}</Tag>
              </Link>
            ))}
          </div>
        </div>
      )}

      {data.pois.length > 0 && (
        <div className="stack g8" style={{ paddingTop: 12 }}>
          <h3 className="t-h3">Points of interest ({data.pois.length})</h3>
          {data.pois.map((p) => (
            <Link key={p.id} to={`/routes/${p.route.slug}`} className="card row g12" style={{ flexDirection: "row", alignItems: "center", padding: 14 }}>
              <span className="icon-circle" style={{ width: 36, height: 36, flex: "0 0 auto" }}>
                <Icon name="Pin" size={18} />
              </span>
              <span className="stack g2 grow">
                <span className="t-label">{p.name}</span>
                <span className="t-caption c-600">
                  {POI_LABEL[p.type] ?? p.type} · {p.route.name}
                  {p.kmMark != null ? ` · km ${p.kmMark}` : ""}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function ContribPhoto({ url }: { url: string }) {
  const [broken, setBroken] = useState(false);
  const src = mediaUrl(url);
  return (
    <div style={{ aspectRatio: "1", borderRadius: 10, overflow: "hidden", background: "var(--neutral-100)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      {src && !broken ? <img src={src} alt="" onError={() => setBroken(true)} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <Icon name="Camera" size={20} />}
    </div>
  );
}

function Saved() {
  const { data, error, loading, reload } = useApi<{ items: RouteCardData[] }>("/me/saved");
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !data) return <Loading height={200} />;
  return (
    <div className="stack g12">
      {data.items.map((r) => (
        <RouteRow key={r.id} route={r} tag={r.latestCondition ? { label: r.latestCondition.title, tone: "warning" } : undefined} />
      ))}
      {!data.items.length && (
        <p className="empty">
          No saved routes yet. <Link to="/explore" className="c-700">Explore routes</Link>
        </p>
      )}
    </div>
  );
}

function History() {
  const sessions = useApi<{ items: Session[] }>("/sessions?limit=20");
  const viewed = useApi<{ items: (RouteCardData & { viewedAt: string })[] }>("/me/history");
  return (
    <div className="stack g20">
      <div className="stack g12">
        <h3 className="t-h3">Recent sessions</h3>
        {sessions.loading && <Loading height={80} />}
        {sessions.data?.items.map((s) => (
          <Link key={s.id} to={`/sessions/${s.id}`} className="card row g12" style={{ flexDirection: "row", alignItems: "center", padding: "14px 16px" }}>
            <span className="icon-circle" style={{ width: 40, height: 40, flex: "0 0 auto" }}>
              <Icon name="Activity" size={18} />
            </span>
            <div className="stack g2 grow">
              <p className="t-label">{s.route?.name ?? `${ACTIVITY_LABEL[s.activityType]} session`}</p>
              <p className="t-caption c-600">
                {new Date(s.startedAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · {km(s.distanceKm)} · {clock(s.movingTimeSec)}
              </p>
            </div>
            <Icon name="Arrow" size={16} />
          </Link>
        ))}
        {sessions.data && !sessions.data.items.length && <p className="empty">No sessions yet — start one from any route.</p>}
      </div>
      <div className="stack g12">
        <h3 className="t-h3">Recently viewed</h3>
        {viewed.data?.items.map((r) => (
          <RouteRow key={r.id} route={r} meta={`Viewed ${timeAgo(r.viewedAt).toLowerCase()} · ${km(r.distanceKm)} · ${r.regency}`} />
        ))}
        {viewed.data && !viewed.data.items.length && <p className="empty">Routes you open show up here.</p>}
      </div>
    </div>
  );
}

function Settings({ me, onSaved, show }: { me: Me; onSaved: (m: Me) => void; show: (s: string) => void }) {
  const [prefs, setPrefs] = useState(me);
  async function set(patch: Partial<Me>) {
    const prev = prefs;
    setPrefs({ ...prefs, ...patch });
    try {
      const r = await api<{ user: Me }>("/me/preferences", { method: "PATCH", body: patch });
      onSaved(r.user);
    } catch (e) {
      setPrefs(prev);
      show(errorMessage(e));
    }
  }
  const row = (title: string, text: string, key: "offRouteAlerts" | "hazardAlerts" | "groupMessageAlerts" | "pushEnabled" | "lightingTips") => (
    <div className="row between g12" style={{ padding: "14px 0", borderBottom: "1px solid var(--neutral-100)" }}>
      <div className="stack g2">
        <p className="t-label">{title}</p>
        <p className="t-caption c-600">{text}</p>
      </div>
      <Toggle on={prefs[key]} onChange={(v) => set({ [key]: v })} label={title} />
    </div>
  );
  return (
    <div className="card" style={{ gap: 0, padding: "4px 18px" }}>
      {row("Off-route alerts", `Warn me when I’m ${prefs.offRouteDistanceM} m off route for ${prefs.offRouteSeconds} s`, "offRouteAlerts")}
      {prefs.offRouteAlerts && (
        <div className="row g12" style={{ padding: "12px 0", borderBottom: "1px solid var(--neutral-100)" }}>
          <label className="stack g4 grow t-caption c-600">
            Distance
            <select className="input" value={prefs.offRouteDistanceM} onChange={(e) => set({ offRouteDistanceM: Number(e.target.value) })}>
              {[25, 50, 100, 200].map((v) => (
                <option key={v} value={v}>
                  {v} m
                </option>
              ))}
            </select>
          </label>
          <label className="stack g4 grow t-caption c-600">
            For
            <select className="input" value={prefs.offRouteSeconds} onChange={(e) => set({ offRouteSeconds: Number(e.target.value) })}>
              {[10, 30, 60, 120].map((v) => (
                <option key={v} value={v}>
                  {v} s
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {row("Hazard alerts", "New condition reports on routes I’ve saved", "hazardAlerts")}
      {row("Group messages", "Notify me about new messages in group chats", "groupMessageAlerts")}
      {row("Lighting tips", "Remind me about unlit sections before evening sessions", "lightingTips")}
      {row("Push notifications", "Allow notifications on this device", "pushEnabled")}
    </div>
  );
}

function EditProfile({ me, onClose, onSaved }: { me: Me; onClose: () => void; onSaved: (m: Me) => void }) {
  const [name, setName] = useState(me.name);
  const [bio, setBio] = useState(me.bio ?? "");
  const [regency, setRegency] = useState(me.regency ?? "");
  const [activities, setActivities] = useState<Activity[]>(me.activities);
  const [goal, setGoal] = useState(String(me.weeklyGoalKm));
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ user: Me }>("/me", { method: "PATCH", body: { name, bio: bio || null, regency: regency || null, activities, weeklyGoalKm: Number(goal) || 0 } });
      onSaved(r.user);
    } catch (e2) {
      setErr(e2);
      setBusy(false);
    }
  }
  return (
    <Sheet title="Edit profile" onClose={onClose}>
      <form onSubmit={submit} className="stack g18" style={{ gap: 18 }}>
        <Field label="Name" error={fieldError(err, "name")}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} />
        </Field>
        <Field label="Bio" error={fieldError(err, "bio")}>
          <textarea className="input" rows={3} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={280} placeholder="Sunrise runner, weekend gravel rider…" />
        </Field>
        <Field label="Home regency">
          <select className="input" value={regency} onChange={(e) => setRegency(e.target.value)}>
            <option value="">Not set</option>
            {REGENCIES.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </Field>
        <div className="stack g10">
          <p className="t-label-sm">Activities</p>
          <div className="row g8 wrap">
            {(Object.keys(ACTIVITY_LABEL) as Activity[]).map((a) => (
              <button type="button" key={a} className={`chip ${activities.includes(a) ? "selected" : ""}`} onClick={() => setActivities((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]))}>
                {ACTIVITY_LABEL[a]}
              </button>
            ))}
          </div>
        </div>
        <Field label="Weekly goal (km)" error={fieldError(err, "weeklyGoalKm")}>
          <input className="input" type="number" inputMode="numeric" min={0} max={2000} value={goal} onChange={(e) => setGoal(e.target.value)} />
        </Field>
        {!!err && !fieldError(err, "name") && <p className="helper error">{errorMessage(err)}</p>}
        <div className="btn-row">
          <button type="button" className="btn btn-outline-light" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-dark" disabled={busy}>
            Save
          </button>
        </div>
      </form>
    </Sheet>
  );
}

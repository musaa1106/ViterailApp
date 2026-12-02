import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Avatar, ErrorBox, Field, Loading, SectionTitle, Sheet, Tabs, Toast } from "../components/ui";
import { api, errorMessage, fieldError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ACTIVITY_LABEL, dayNum, hhmm, km, monthShort, weekdayShort } from "../lib/format";
import { useApi, useToast } from "../lib/hooks";
import type { Meetup, Thread } from "../lib/types";
import { ForumRow } from "./Home";

interface Channel {
  id: string;
  slug: string;
  name: string;
  description: string;
  recentCount: number;
}
type Sort = "recent" | "top" | "unanswered";

/** 08 Community Forums — Mobile. */
export default function Community() {
  const { channel } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [sort, setSort] = useState<Sort>("recent");
  const [newOpen, setNewOpen] = useState(false);
  const { toast, show } = useToast();
  const channels = useApi<{ items: Channel[] }>("/channels");
  const threadsPath = channel ? `/channels/${channel}/threads?sort=${sort === "top" ? "top" : "recent"}&limit=30` : "/threads/trending";
  const threads = useApi<{ items: Thread[] }>(threadsPath);
  const meetups = useApi<{ items: Meetup[] }>("/meetups");
  const current = channels.data?.items.find((c) => c.slug === channel);

  let items = threads.data?.items ?? [];
  if (sort === "unanswered") items = items.filter((t) => t.replyCount === 0);
  if (sort === "top" && !channel) items = [...items].sort((a, b) => b.replyCount - a.replyCount);

  async function rsvp(m: Meetup) {
    if (!user) return nav(`/login?next=/community&to=Community`);
    try {
      const r = await api<{ going: boolean; goingCount: number }>(`/meetups/${m.id}/rsvp`, { method: m.going ? "DELETE" : "POST" });
      meetups.setData((d) => d && { items: d.items.map((x) => (x.id === m.id ? { ...x, going: r.going, goingCount: r.goingCount } : x)) });
      show(r.going ? "You’re in — see you there!" : "RSVP cancelled");
    } catch (e) {
      show(errorMessage(e));
    }
  }

  return (
    <div className="page" style={{ paddingTop: 28 }}>
      <div className="stack g12">
        <p className="t-overline c-700">Community</p>
        <h1 className="t-h1">{current?.name ?? "Forums"}</h1>
        <p className="t-body c-600">{current?.description ?? "Safety alerts, route conditions, gear talk and group rides from runners and cyclists around Jogja."}</p>
        <button className="btn btn-dark btn-block" onClick={() => (user ? setNewOpen(true) : nav(`/login?next=${encodeURIComponent(location.pathname)}&to=Community`))}>
          <Icon name="Plus" size={18} /> New thread
        </button>
      </div>

      <div className="row g8" style={{ overflowX: "auto", scrollbarWidth: "none", margin: "0 -16px", padding: "0 16px" }}>
        <Link to="/community" className={`chip ${!channel ? "selected" : ""}`}>
          Trending
        </Link>
        {channels.data?.items.map((c) => (
          <Link key={c.slug} to={`/community/${c.slug}`} className={`chip ${channel === c.slug ? "selected" : ""}`} style={{ whiteSpace: "nowrap" }}>
            {c.name}
            {c.recentCount > 0 && <span className="t-tag" style={{ opacity: 0.7 }}>{c.recentCount}</span>}
          </Link>
        ))}
      </div>

      <Tabs
        underline
        tabs={[
          { value: "recent", label: "Latest" },
          { value: "top", label: "Top" },
          { value: "unanswered", label: "Unanswered" },
        ]}
        value={sort}
        onChange={setSort}
      />

      <div className="stack g12">
        {threads.error && <ErrorBox error={threads.error} onRetry={threads.reload} />}
        {threads.loading && !threads.data && [0, 1, 2].map((i) => <Loading key={i} height={90} />)}
        {items.map((t) => (
          <ForumRow key={t.id} thread={t} />
        ))}
        {threads.data && !items.length && <p className="empty">{sort === "unanswered" ? "Every thread here has a reply." : "No threads yet — start the conversation."}</p>}
      </div>

      <section className="section">
        <SectionTitle title="Upcoming meetups" subtitle="Group runs and rides you can join" />
        {meetups.data?.items.map((m) => (
          <div key={m.id} className="card" style={{ gap: 12 }}>
            <div className="row g14">
              <div className="stack center" style={{ background: "var(--green-100)", borderRadius: 12, width: 56, height: 60, alignItems: "center", flex: "0 0 auto" }}>
                <p className="t-stat-m c-950">{dayNum(m.startsAt)}</p>
                <p className="t-tag c-700">{monthShort(m.startsAt)}</p>
              </div>
              <div className="stack g4 grow">
                <p className="t-h3">{m.title}</p>
                <p className="t-caption c-600">
                  {weekdayShort(m.startsAt)} {hhmm(m.startsAt)} · {m.meetingPoint}
                  {m.distanceKm ? ` · ${km(m.distanceKm)}` : ""} · {ACTIVITY_LABEL[m.activityType]}
                </p>
              </div>
            </div>
            <div className="row between">
              <div className="row g8">
                <div className="row" style={{ paddingLeft: 8 }}>
                  {m.attendeesPreview?.slice(0, 3).map((a, i) => (
                    <span key={a.id} style={{ marginLeft: -8 }}>
                      <Avatar name={a.name} url={a.avatarUrl} size={28} tone={i % 2 ? "700" : "500"} ring />
                    </span>
                  ))}
                </div>
                <p className="t-label-sm">{m.goingCount} going</p>
              </div>
              <div className="row g8">
                {m.going && m.conversationId && (
                  <Link to={`/messages/${m.conversationId}`} className="muted-link">
                    Group chat
                  </Link>
                )}
                <button className={`btn ${m.going ? "btn-outline-light" : "btn-dark"}`} style={{ padding: "8px 14px" }} onClick={() => rsvp(m)}>
                  {m.going ? "Going ✓" : "Join"}
                </button>
              </div>
            </div>
          </div>
        ))}
        {meetups.data && !meetups.data.items.length && <p className="empty">No meetups planned yet.</p>}
      </section>

      <div className="notice notice-mint" style={{ alignItems: "flex-start" }}>
        <Icon name="Shield" size={18} />
        <div className="stack g4">
          <p className="t-label">Posting a hazard?</p>
          <p>Say where (street or km mark), when you saw it and whether it affects runners, cyclists or both. For a specific route, use “Report a condition” on the route page so riders get a warning banner.</p>
        </div>
      </div>

      {newOpen && (
        <NewThreadSheet
          channels={channels.data?.items ?? []}
          initial={channel}
          onClose={() => setNewOpen(false)}
          onCreated={(id) => {
            setNewOpen(false);
            nav(`/threads/${id}`);
          }}
        />
      )}
      <Toast text={toast} />
    </div>
  );
}

function NewThreadSheet({ channels, initial, onClose, onCreated }: { channels: Channel[]; initial?: string; onClose: () => void; onCreated: (id: string) => void }) {
  const [slug, setSlug] = useState(initial ?? channels[0]?.slug ?? "");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [affects, setAffects] = useState<"RUNNERS" | "CYCLISTS" | "BOTH">("BOTH");
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const t = await api<{ id: string }>(`/channels/${slug}/threads`, { body: { title, body, affects } });
      onCreated(t.id);
    } catch (e2) {
      setErr(e2);
      setBusy(false);
    }
  }
  return (
    <Sheet title="New thread" onClose={onClose}>
      <form onSubmit={submit} className="stack g20">
        <div className="stack g10">
          <p className="t-label-sm">Channel</p>
          <div className="row g8 wrap">
            {channels.map((c) => (
              <button type="button" key={c.slug} className={`chip ${slug === c.slug ? "selected" : ""}`} onClick={() => setSlug(c.slug)}>
                {c.name}
              </button>
            ))}
          </div>
        </div>
        <Field label="Title" error={fieldError(err, "title")}>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Street lights out on Jl. Kaliurang km 7–9" required minLength={4} maxLength={140} />
        </Field>
        <Field label="Details" error={fieldError(err, "body")}>
          <textarea className="input" rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Where, when, and anything riders should know" required maxLength={8000} />
        </Field>
        <div className="stack g10">
          <p className="t-label-sm">Affects</p>
          <div className="row g8">
            {(["BOTH", "RUNNERS", "CYCLISTS"] as const).map((a) => (
              <button type="button" key={a} className={`chip ${affects === a ? "selected" : ""}`} onClick={() => setAffects(a)}>
                {a === "BOTH" ? "Both" : a === "RUNNERS" ? "Runners" : "Cyclists"}
              </button>
            ))}
          </div>
        </div>
        {!!err && !fieldError(err, "title") && !fieldError(err, "body") && <p className="helper error">{errorMessage(err)}</p>}
        <div className="btn-row">
          <button type="button" className="btn btn-outline-light" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-dark" disabled={busy}>
            Post thread
          </button>
        </div>
      </form>
    </Sheet>
  );
}

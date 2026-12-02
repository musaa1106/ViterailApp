import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { RouteCard, RouteRow } from "../components/RouteCard";
import { Avatar, CardHeader, ErrorBox, Loading, SectionTitle } from "../components/ui";
import { useAuth } from "../lib/auth";
import { ACTIVITY_LABEL, chatTime, dayNum, greeting, hhmm, hoursMinutes, km, monthShort, shortName, timeAgo } from "../lib/format";
import { useApi } from "../lib/hooks";
import type { Condition, Conversation, Meetup, RouteCardData, Thread } from "../lib/types";

interface HomeData {
  greeting: { firstName: string; regency: string | null };
  weather: { regency: string; temperatureC: number | null; summary: string; humidityPct: number | null; wind: string; sunrise: string; sunset: string; bestTime: { start: string; end: string } | null; rainWarning: string | null; airQuality?: string } | null;
  recentlyViewed: RouteCardData[];
  newNearYou: (RouteCardData & { createdAt?: string; status?: string; mine?: boolean })[];
  trendingThreads: Thread[];
  week: { totalKm: number; goalKm: number; sessions: number; climbedM: number; movingTimeSec: number; days: { day: string; km: number }[] };
  nextGroupRide: (Meetup & { route?: { name: string; slug: string } | null }) | null;
  conversations: { items: (Conversation & { lastMessage?: Conversation["lastMessage"] })[]; unreadTotal: number };
  savedRouteAlerts: (Condition & { route: { id: string; name: string; slug: string } })[];
  contributions: { id: string; name: string; slug: string; status: string; createdAt: string; viewCount: number }[];
  recommended: { reason: string | null; items: RouteCardData[] };
  moderation: { onDuty: boolean; shiftEndsAt: string | null; queueCount: number; urgentSafetyIssues: number; escalations: number } | null;
}

/** 01b Home — Signed In (and 01c for moderators, which adds the duty banner). */
export default function Home() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi<HomeData>("/home");
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const w = data?.weather;
  const maxDay = Math.max(1, ...(data?.week.days.map((d) => d.km) ?? [1]));

  return (
    <>
      {/* Welcome */}
      <section style={{ background: "var(--green-950)", padding: "28px 20px" }} className="stack g24">
        <div className="stack g16">
          <p className="t-overline c-100">{today}</p>
          <h1 className="t-h1 c-0">
            {greeting()}, {data?.greeting.firstName ?? user?.name.split(" ")[0]}
          </h1>
          <p className="t-body-lg c-400">{summaryLine(data)}</p>
          <div className="row g12 wrap">
            <Link to="/explore" className="btn btn-primary" style={{ width: 169 }}>
              Start a session
            </Link>
            <Link to="/explore" className="btn btn-outline-dark" style={{ width: 169 }}>
              Explore routes
            </Link>
            <Link to="/contribute" className="btn btn-outline-dark" style={{ width: 169 }}>
              Add a route
            </Link>
          </div>
        </div>

        {data?.moderation && (
          <Link to="/mod" className="row g12" style={{ background: "var(--green-100)", borderRadius: 16, padding: "14px 16px" }}>
            <span className="icon-circle" style={{ width: 40, height: 40, background: "var(--green-950)", color: "var(--neutral-0)" }}>
              <Icon name="Shield" size={20} />
            </span>
            <div className="stack g2 grow">
              <p className="t-label">{data.moderation.onDuty ? `You’re on moderator duty${data.moderation.shiftEndsAt ? ` until ${hhmm(data.moderation.shiftEndsAt)}` : ""}` : "Moderator tools"}</p>
              <p className="t-caption c-700">
                {data.moderation.queueCount} waiting in the review queue
                {data.moderation.urgentSafetyIssues ? ` · ${data.moderation.urgentSafetyIssues} urgent safety issue${data.moderation.urgentSafetyIssues > 1 ? "s" : ""}` : ""}
                {data.moderation.escalations ? ` · ${data.moderation.escalations} escalation waiting` : ""}
              </p>
            </div>
            <Icon name="Arrow" size={18} />
          </Link>
        )}

        {/* Today's conditions */}
        <div className="stack g14" style={{ background: "var(--green-700)", borderRadius: 20, padding: 22 }}>
          <div className="row g14">
            <span className="icon-circle" style={{ width: 48, height: 48 }}>
              <Icon name="Sun" size={24} />
            </span>
            <div className="stack g2">
              <p className="t-h3 c-0">{w ? `${w.temperatureC ?? "—"}°C · ${w.summary}` : "Loading conditions…"}</p>
              {w && (
                <p className="t-caption c-400" style={{ color: "#c9d8d2" }}>
                  {w.regency}
                  {w.humidityPct != null ? ` · humidity ${w.humidityPct}%` : ""} · {w.wind} wind
                </p>
              )}
            </div>
          </div>
          <div className="row g10">
            {[
              ["Best time", w?.bestTime ? `${w.bestTime.start}–${w.bestTime.end}` : "—"],
              ["Sunset", w?.sunset ?? "—"],
              ["Sunrise", w?.sunrise ?? "—"],
            ].map(([l, v]) => (
              <div key={l} className="stack g2 grow" style={{ background: "var(--green-950)", borderRadius: 12, padding: "10px 12px" }}>
                <p className="t-caption c-400">{l}</p>
                <p className="t-label c-100">{v}</p>
              </div>
            ))}
          </div>
          {w?.rainWarning && (
            <p className="row g12 t-caption c-warn-100">
              <Icon name="Alert" size={16} />
              {w.rainWarning}
            </p>
          )}
        </div>
      </section>

      <div className="page" style={{ gap: 20 }}>
        {loading && !data && <Loading height={300} />}
        {data && (
          <>
            {data.recentlyViewed.length > 0 && (
              <section className="section">
                <SectionTitle title="Pick up where you left off" subtitle="Routes you viewed recently" action={<Link to="/profile?tab=history" className="muted-link">View history</Link>} />
                <div className="hscroll">
                  {data.recentlyViewed.map((r) => (
                    <RouteCard key={r.id} route={r} region={`Viewed ${timeAgo(r.viewedAt).toLowerCase()} · ${r.regency}`} />
                  ))}
                </div>
              </section>
            )}

            {data.newNearYou.length > 0 && (
              <section className="card" style={{ gap: 12 }}>
                <CardHeader title="New routes near you" action={<Link to="/explore?sort=newest" className="muted-link">See all new</Link>} />
                {data.newNearYou.map((r) => (
                  <RouteRow
                    key={r.id}
                    route={r}
                    meta={`${ACTIVITY_LABEL[r.activityType]} · ${km(r.distanceKm)} · ${r.regency}${r.mine ? " · your submission" : r.createdAt ? ` · added ${timeAgo(r.createdAt).toLowerCase()}` : ""}`}
                    tag={r.status === "PENDING" ? { label: "Pending review", tone: "warning" } : { label: "New", tone: "mint" }}
                  />
                ))}
              </section>
            )}

            <section className="section" style={{ gap: 14 }}>
              <SectionTitle title="Trending in the community" subtitle="Popular threads from riders and runners near you" action={<Link to="/community" className="muted-link">Go to forums</Link>} />
              {data.trendingThreads.slice(0, 3).map((t) => (
                <ForumRow key={t.id} thread={t} />
              ))}
              {!data.trendingThreads.length && <p className="empty">No busy threads yet — start one in Community.</p>}
            </section>

            {/* This week */}
            <section className="card">
              <CardHeader title="This week" action={<Link to="/profile?tab=history" className="muted-link">Activity history</Link>} />
              <div className="row g8" style={{ alignItems: "baseline" }}>
                <p className="t-stat">{data.week.totalKm.toFixed(1)}</p>
                <p className="t-label-sm c-600">/ {data.week.goalKm} km goal</p>
              </div>
              <div style={{ background: "var(--neutral-100)", borderRadius: 999, height: 8 }}>
                <div style={{ background: "var(--green-500)", height: 8, borderRadius: 4, width: `${Math.min(100, (data.week.totalKm / Math.max(1, data.week.goalKm)) * 100)}%` }} />
              </div>
              <div className="row between" style={{ alignItems: "flex-end", height: 92 }}>
                {data.week.days.map((d, i) => (
                  <div key={i} className="stack g6" style={{ alignItems: "center" }}>
                    <div style={{ width: 28, borderRadius: 4, height: d.km ? Math.max(8, (d.km / maxDay) * 64) : 4, background: d.km ? "var(--green-700)" : "var(--neutral-100)" }} title={`${d.km.toFixed(1)} km`} />
                    <p className="t-caption c-600">{d.day}</p>
                  </div>
                ))}
              </div>
              <div className="row between" style={{ paddingTop: 4 }}>
                {[
                  [String(data.week.sessions), "Sessions"],
                  [`${Math.round(data.week.climbedM)} m`, "Climbed"],
                  [hoursMinutes(data.week.movingTimeSec), "Moving time"],
                ].map(([v, l]) => (
                  <div key={l} className="stack g2">
                    <p className="t-label">{v}</p>
                    <p className="t-caption c-600">{l}</p>
                  </div>
                ))}
              </div>
            </section>

            {data.nextGroupRide && (
              <section className="card card-dark">
                <p className="t-overline c-100">Your next group ride</p>
                <div className="row g14">
                  <div className="stack center" style={{ background: "var(--green-100)", borderRadius: 12, width: 56, height: 60, alignItems: "center", flex: "0 0 auto" }}>
                    <p className="t-stat-m c-950">{dayNum(data.nextGroupRide.startsAt)}</p>
                    <p className="t-tag c-700">{monthShort(data.nextGroupRide.startsAt)}</p>
                  </div>
                  <div className="stack g4">
                    <p className="t-h3 c-0">{data.nextGroupRide.title}</p>
                    <p className="t-caption c-400">
                      {new Date(data.nextGroupRide.startsAt).toLocaleDateString("en-GB", { weekday: "short" })} {hhmm(data.nextGroupRide.startsAt)} · {data.nextGroupRide.meetingPoint}
                      {data.nextGroupRide.distanceKm ? ` · ${km(data.nextGroupRide.distanceKm)}` : ""}
                    </p>
                  </div>
                </div>
                <div className="row g16">
                  <div className="row" style={{ paddingLeft: 8 }}>
                    {data.nextGroupRide.attendeesPreview?.slice(0, 4).map((a, i) => (
                      <span key={a.id} style={{ marginLeft: -8 }}>
                        <Avatar name={a.name} url={a.avatarUrl} size={30} tone={i % 2 ? "700" : "500"} ring />
                      </span>
                    ))}
                  </div>
                  <p className="t-label-sm c-100">{data.nextGroupRide.goingCount} going · you’re in</p>
                </div>
                {data.nextGroupRide.conversationId && (
                  <Link to={`/messages/${data.nextGroupRide.conversationId}`} className="btn btn-primary btn-block">
                    Open group chat <Icon name="Arrow" size={18} />
                  </Link>
                )}
              </section>
            )}

            <section className="card" style={{ gap: 6 }}>
              <div className="stack g12" style={{ marginBottom: 6 }}>
                <h3 className="t-h3">Your groups &amp; messages</h3>
                <Link to="/messages" className="muted-link">
                  Open messages
                </Link>
              </div>
              {data.conversations.items.slice(0, 4).map((c) => (
                <ConversationRow key={c.id} conv={c} />
              ))}
              {!data.conversations.items.length && <p className="empty">No conversations yet.</p>}
            </section>

            {data.savedRouteAlerts.length > 0 && (
              <section className="card" style={{ gap: 10 }}>
                <CardHeader title="Alerts on your saved routes" />
                {data.savedRouteAlerts.map((a) => (
                  <Link key={a.id} to={`/routes/${a.route.slug}`} className="notice notice-warning">
                    <Icon name="Alert" size={18} />
                    <div className="stack g2">
                      <p className="t-label">{a.title}</p>
                      <p>
                        {a.route.name}
                        {a.kmStart != null ? ` · km ${a.kmStart}${a.kmEnd != null ? `–${a.kmEnd}` : ""}` : ""}
                      </p>
                      <p>
                        {timeAgo(a.createdAt)} · {a.confirmations} confirmation{a.confirmations === 1 ? "" : "s"}
                      </p>
                    </div>
                  </Link>
                ))}
              </section>
            )}

            <section className="card" style={{ gap: 10 }}>
              <CardHeader title="Your contributions" action={<Link to="/profile?tab=contributions" className="muted-link">View all</Link>} />
              {data.contributions.map((c) =>
                c.status === "PENDING" ? (
                  <div key={c.id} className="row g12" style={{ alignItems: "flex-start" }}>
                    <Icon name="Clock" size={18} />
                    <div className="stack g4">
                      <p className="t-label">{c.name}</p>
                      <p className="t-caption c-600">Pending review · submitted {timeAgo(c.createdAt).toLowerCase()} · usually reviewed within 48 h</p>
                    </div>
                  </div>
                ) : (
                  <div key={c.id} className="row g12">
                    <Icon name={c.status === "APPROVED" ? "Check" : "Alert"} size={18} />
                    <p className="t-caption">
                      {c.status === "APPROVED" ? `${c.name} was approved — ${c.viewCount} riders viewed it` : `${c.name} needs changes — see the moderator note`}
                    </p>
                  </div>
                ),
              )}
              {!data.contributions.length && (
                <p className="t-caption c-600">
                  Know a good route? <Link to="/contribute" className="c-700">Add it</Link> and help the next runner.
                </p>
              )}
            </section>
          </>
        )}
      </div>

      {data && data.recommended.items.length > 0 && (
        <section className="section" style={{ padding: "8px 20px 36px" }}>
          <SectionTitle title="Recommended for you" subtitle={data.recommended.reason ?? "Popular with riders near you"} action={<Link to="/explore" className="muted-link">Explore more</Link>} />
          <div className="hscroll">
            {data.recommended.items.map((r) => (
              <RouteCard key={r.id} route={r} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function summaryLine(d: HomeData | null) {
  if (!d) return "Checking today’s conditions…";
  const parts: string[] = [];
  if (d.newNearYou.length) parts.push(`${d.newNearYou.length} new route${d.newNearYou.length > 1 ? "s" : ""} near ${d.greeting.regency ?? "you"}`);
  if (d.nextGroupRide) parts.push(`your ${new Date(d.nextGroupRide.startsAt).toLocaleDateString("en-GB", { weekday: "long" })} group ride has ${d.nextGroupRide.goingCount} people going`);
  const lead = d.weather?.rainWarning ? "Rain is on the way later" : "Great morning for a ride";
  return parts.length ? `${lead} — ${parts.join(" and ")}.` : `${lead}. Find a route and get moving.`;
}

/** Figma: Forum Row. */
export function ForumRow({ thread }: { thread: Thread }) {
  return (
    <Link to={`/threads/${thread.id}`} className="forum-row">
      <Avatar name={thread.author.name} url={thread.author.avatarUrl} size={40} />
      <div className="stack g6 grow">
        <p className="t-h3">{thread.title}</p>
        <p className="t-caption c-600">
          {shortName(thread.author.name)} · {thread.channel ? `${thread.channel.name} · ` : ""}
          {timeAgo(thread.lastActivityAt)}
        </p>
      </div>
      <span className="row g6 t-label-sm">
        <Icon name="Chat" size={16} />
        {thread.replyCount}
      </span>
    </Link>
  );
}

/** Figma: Conversation Row (+ unread pill). */
export function ConversationRow({ conv, active }: { conv: Conversation; active?: boolean }) {
  const title = conv.type === "GROUP" ? (conv.name ?? "Group") : (conv.otherUser?.name ?? conv.name ?? "Conversation");
  const preview = conv.lastMessage ? `${conv.type === "GROUP" ? `${conv.lastMessage.sender.name.split(" ")[0]}: ` : ""}${conv.lastMessage.body}` : conv.unread ? `${conv.unread} new message${conv.unread > 1 ? "s" : ""}` : conv.type === "GROUP" ? "Group chat" : "Direct message";
  return (
    <Link to={`/messages/${conv.id}`} className={`row g8`} style={{ width: "100%" }}>
      <div className={`conv-row ${active ? "active" : ""}`}>
        <Avatar name={title} url={conv.otherUser?.avatarUrl} size={40} />
        <div className="stack g2 grow">
          <div className="row between g8">
            <p className="t-label" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {conv.type === "DIRECT" ? shortName(title) : title}
            </p>
            <p className="t-caption c-600" style={{ flex: "0 0 auto" }}>
              {chatTime(conv.lastMessageAt)}
            </p>
          </div>
          <p className="t-caption c-600" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {preview}
          </p>
        </div>
      </div>
      {conv.unread > 0 && <span className="unread">{conv.unread}</span>}
    </Link>
  );
}

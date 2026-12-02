import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Icon, type IconName } from "../components/Icon";
import { ErrorBox, Loading } from "../components/ui";
import { api } from "../lib/api";
import { timeAgo } from "../lib/format";
import { useApi, useLiveEvents } from "../lib/hooks";
import type { Notification } from "../lib/types";

const ICON: Record<string, IconName> = {
  GROUP_INVITE: "Users",
  NEW_MESSAGE: "Chat",
  ROUTE_APPROVED: "Check",
  ROUTE_REJECTED: "Flag",
  HAZARD_ON_SAVED_ROUTE: "Alert",
  MODERATOR_WARNING: "Shield",
};

/** Notifications: group invites, route decisions, hazards on saved routes. Opening the list marks them read. */
export default function Notifications() {
  const nav = useNavigate();
  const { data, error, loading, reload } = useApi<{ items: Notification[]; unread: number }>("/me/notifications?limit=50");
  useLiveEvents((e) => e.type === "notification" && reload());

  useEffect(() => {
    if (data?.unread) void api("/me/notifications/read", { body: {} }).then(() => window.dispatchEvent(new Event("viterail:notifications-read")));
  }, [data?.unread]);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <div className="page" style={{ paddingTop: 28 }}>
      <h1 className="t-h1">Notifications</h1>
      {loading && !data && <Loading height={200} />}
      {data && !data.items.length && <p className="empty">Nothing yet. Group invites, route decisions and hazard alerts show up here.</p>}
      <div className="stack g8">
        {data?.items.map((n) => (
          <button
            key={n.id}
            className="card row g12"
            onClick={() => n.link && nav(n.link.replace(/^\/me\/contributions$/, "/profile"))}
            style={{ flexDirection: "row", alignItems: "flex-start", textAlign: "left", cursor: n.link ? "pointer" : "default", padding: 14, background: n.readAt ? "var(--neutral-0)" : "var(--green-100)" }}
          >
            <span className="icon-circle" style={{ width: 36, height: 36, flex: "0 0 auto" }}>
              <Icon name={ICON[n.type] ?? "Mail"} size={18} />
            </span>
            <span className="stack g2 grow">
              <span className="t-label">{n.title}</span>
              {n.body && <span className="t-caption c-600">{n.body}</span>}
              <span className="t-caption c-600">{timeAgo(n.createdAt)}</span>
            </span>
            {!n.readAt && <span style={{ width: 8, height: 8, borderRadius: 4, background: "var(--green-700)", marginTop: 6 }} aria-label="Unread" />}
          </button>
        ))}
      </div>
    </div>
  );
}

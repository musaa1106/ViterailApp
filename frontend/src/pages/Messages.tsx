import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Avatar, ErrorBox, Loading, Sheet, Tabs } from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { chatTime, hhmm, shortName } from "../lib/format";
import { useApi, useLiveEvents } from "../lib/hooks";
import type { Conversation, Message, UserCard } from "../lib/types";
import { ConversationRow } from "./Home";

type Filter = "ALL" | "DIRECT" | "GROUP";

/** 09a Messages — Mobile (inbox). */
export function Inbox() {
  const nav = useNavigate();
  const [filter, setFilter] = useState<Filter>("ALL");
  const [q, setQ] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const { data, error, loading, reload, setData } = useApi<{ items: Conversation[]; unreadTotal: number }>("/conversations");

  // New messages arrive live; bump the conversation to the top with an unread count.
  useLiveEvents((e) => {
    // Someone added you to a group: show it straight away.
    if (e.type === "notification" && e.notification.type === "GROUP_INVITE") return reload();
    if (e.type !== "message") return;
    setData((d) => {
      if (!d) return d;
      const found = d.items.find((c) => c.id === e.conversationId);
      if (!found) {
        reload();
        return d;
      }
      const updated = { ...found, lastMessage: e.message, lastMessageAt: e.message.createdAt, unread: found.unread + 1 };
      return { unreadTotal: d.unreadTotal + 1, items: [updated, ...d.items.filter((c) => c.id !== e.conversationId)] };
    });
  });

  const items = (data?.items ?? []).filter((c) => (filter === "ALL" || c.type === filter) && (!q || (c.name ?? c.otherUser?.name ?? "").toLowerCase().includes(q.toLowerCase())));

  return (
    <div className="page" style={{ paddingTop: 28 }}>
      <div className="row between">
        <h1 className="t-h1">Messages</h1>
        <button className="icon-btn" style={{ background: "var(--green-950)", color: "var(--neutral-0)" }} aria-label="New message" onClick={() => setNewOpen(true)}>
          <Icon name="Pencil" size={18} />
        </button>
      </div>
      <div className="row g8" style={{ background: "var(--neutral-0)", border: "1px solid var(--neutral-100)", borderRadius: 999, padding: "0 16px" }}>
        <Icon name="Search" size={18} color="var(--neutral-600)" />
        <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people and groups" aria-label="Search conversations" style={{ border: 0, outline: 0, background: "none", padding: "12px 0", fontSize: 15 }} />
      </div>
      <Tabs
        tabs={[
          { value: "ALL", label: `All${data?.unreadTotal ? ` (${data.unreadTotal})` : ""}` },
          { value: "DIRECT", label: "Direct" },
          { value: "GROUP", label: "Groups" },
        ]}
        value={filter}
        onChange={setFilter}
      />
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && [0, 1, 2, 3].map((i) => <Loading key={i} height={64} />)}
      <div className="stack g4">
        {items.map((c) => (
          <ConversationRow key={c.id} conv={c} />
        ))}
      </div>
      {data && !items.length && <p className="empty">{q ? "No conversations match that search." : "No conversations yet. Join a meetup or message another rider."}</p>}
      {newOpen && <NewMessageSheet onClose={() => setNewOpen(false)} onOpen={(id) => nav(`/messages/${id}`)} />}
    </div>
  );
}

function NewMessageSheet({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  const [mode, setMode] = useState<"DIRECT" | "GROUP">("DIRECT");
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<UserCard[]>([]);
  const [picked, setPicked] = useState<UserCard[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { user } = useAuth();
  useEffect(() => {
    if (q.trim().length < 2) return setPeople([]);
    const t = setTimeout(
      () =>
        api<{ items: UserCard[] }>("/users/search", { query: { q: q.trim() } })
          .then((r) => setPeople(r.items.filter((u) => u.id !== user?.id)))
          .catch((e) => setErr(errorMessage(e))),
      250,
    );
    return () => clearTimeout(t);
  }, [q, user?.id]);

  async function start(u: UserCard) {
    try {
      const c = await api<{ id: string }>("/conversations", { body: { type: "DIRECT", userId: u.id } });
      onOpen(c.id);
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  const toggle = (u: UserCard) => setPicked((p) => (p.some((x) => x.id === u.id) ? p.filter((x) => x.id !== u.id) : [...p, u]));

  async function createGroup(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return setErr("Give the group a name, e.g. “Sunday Kaliurang climb”.");
    if (!picked.length) return setErr("Add at least one rider.");
    setBusy(true);
    setErr(null);
    try {
      const c = await api<{ id: string }>("/conversations", { body: { type: "GROUP", name: name.trim(), memberIds: picked.map((u) => u.id) } });
      onOpen(c.id);
    } catch (e2) {
      setErr(errorMessage(e2));
      setBusy(false);
    }
  }

  return (
    <Sheet title={mode === "GROUP" ? "New group" : "New message"} onClose={onClose}>
      <Tabs
        tabs={[
          { value: "DIRECT", label: "Direct message" },
          { value: "GROUP", label: "Group chat" },
        ]}
        value={mode}
        onChange={(m) => {
          setMode(m);
          setErr(null);
        }}
      />
      <form onSubmit={createGroup} className="stack g12">
        {mode === "GROUP" && (
          <>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Group name, e.g. Sunday Kaliurang climb" aria-label="Group name" maxLength={80} />
            {picked.length > 0 && (
              <div className="row g8 wrap">
                {picked.map((u) => (
                  <button type="button" key={u.id} className="chip selected" onClick={() => toggle(u)} aria-label={`Remove ${u.name}`}>
                    {shortName(u.name)} <Icon name="Close" size={12} />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === "GROUP" ? "Add riders by name or @handle" : "Search by name or @handle"} aria-label="Search people" />
        {err && <p className="helper error">{err}</p>}
        <div className="stack g4">
          {people.map((u) => {
            const on = picked.some((x) => x.id === u.id);
            return (
              <button type="button" key={u.id} className={`menu-item ${on ? "active" : ""}`} onClick={() => (mode === "GROUP" ? toggle(u) : start(u))} aria-pressed={mode === "GROUP" ? on : undefined}>
                <Avatar name={u.name} url={u.avatarUrl} size={36} />
                <span className="stack g2 grow" style={{ alignItems: "flex-start" }}>
                  <span className="t-label">{u.name}</span>
                  <span className="t-caption c-600">@{u.handle}</span>
                </span>
                {mode === "GROUP" && on && <Icon name="Check" size={18} />}
              </button>
            );
          })}
          {q.trim().length >= 2 && !people.length && <p className="t-caption c-600">No riders found.</p>}
        </div>
        {mode === "GROUP" && (
          <button className="btn btn-dark btn-block" disabled={busy}>
            {busy ? "Creating…" : `Create group${picked.length ? ` with ${picked.length} rider${picked.length > 1 ? "s" : ""}` : ""}`}
          </button>
        )}
      </form>
    </Sheet>
  );
}

interface ConvDetail extends Conversation {
  members: UserCard[];
}

/** 09b Chat — Mobile. */
export function Chat() {
  const { id } = useParams();
  const { user } = useAuth();
  const conv = useApi<ConvDetail>(`/conversations/${id}`);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [before, setBefore] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessages(null);
    api<{ items: Message[]; nextBefore: string | null }>(`/conversations/${id}/messages`)
      .then((r) => {
        setMessages(r.items);
        setBefore(r.nextBefore);
        api(`/conversations/${id}/read`, { method: "POST" }).catch(() => {});
      })
      .catch(setError);
  }, [id]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages?.length]);

  useLiveEvents((e) => {
    if (e.type === "message" && e.conversationId === id) {
      setMessages((m) => (m && !m.some((x) => x.id === e.message.id) ? [...m, e.message] : m));
      api(`/conversations/${id}/read`, { method: "POST" }).catch(() => {});
    }
  });

  async function older() {
    if (!before) return;
    const r = await api<{ items: Message[]; nextBefore: string | null }>(`/conversations/${id}/messages`, { query: { before } });
    setMessages((m) => [...r.items, ...(m ?? [])]);
    setBefore(r.nextBefore);
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setSending(true);
    try {
      const m = await api<Message>(`/conversations/${id}/messages`, { body: { body } });
      setMessages((list) => [...(list ?? []), m]);
      setText("");
    } catch (err) {
      setError(err as Error);
    } finally {
      setSending(false);
    }
  }

  const c = conv.data;
  const other = c?.type === "DIRECT" ? c.members.find((m) => m.id !== user?.id) : null;
  const title = c ? (c.type === "GROUP" ? (c.name ?? "Group") : (other?.name ?? "Conversation")) : "";

  return (
    <div className="stack" style={{ minHeight: "calc(100dvh - var(--navbar-h))" }}>
      <header className="row g12" style={{ position: "sticky", top: "var(--navbar-h)", zIndex: 5, background: "var(--neutral-0)", borderBottom: "1px solid var(--neutral-100)", padding: "12px 16px" }}>
        <Link to="/messages" className="icon-btn" aria-label="Back to messages">
          <Icon name="Arrow" size={18} style={{ transform: "rotate(180deg)" }} />
        </Link>
        <Avatar name={title} url={other?.avatarUrl} size={40} />
        <div className="stack g2 grow">
          <p className="t-label">{title}</p>
          <p className="t-caption c-600">{c ? (c.type === "GROUP" ? `${c.members.length} members${c.meetup ? ` · meetup ${chatTime(c.meetup.startsAt)}` : ""}` : `@${other?.handle ?? ""}`) : " "}</p>
        </div>
      </header>

      <div className="stack g10 grow" style={{ padding: "16px 16px 8px" }}>
        {(error || conv.error) && <ErrorBox error={(error ?? conv.error)!} />}
        {!messages && !error && <Loading height={200} />}
        {before && (
          <button className="muted-link" style={{ alignSelf: "center" }} onClick={older}>
            Load earlier messages
          </button>
        )}
        {messages?.map((m, i) => {
          const mine = m.senderId === user?.id;
          const prev = messages[i - 1];
          const showName = !mine && c?.type === "GROUP" && prev?.senderId !== m.senderId;
          const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
          return (
            <div key={m.id} className="stack g4">
              {newDay && (
                <p className="t-caption c-600" style={{ alignSelf: "center", padding: "8px 0" }}>
                  {new Date(m.createdAt).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })}
                </p>
              )}
              <div className="row g8" style={{ justifyContent: mine ? "flex-end" : "flex-start", alignItems: "flex-end" }}>
                {!mine && c?.type === "GROUP" && <Avatar name={m.sender.name} url={m.sender.avatarUrl} size={28} />}
                <div
                  className="stack g4"
                  style={{
                    maxWidth: "78%",
                    padding: "10px 14px",
                    borderRadius: mine ? "16px 16px 4px 16px" : "16px 16px 16px 4px",
                    background: mine ? "var(--green-950)" : "var(--neutral-0)",
                    color: mine ? "var(--neutral-0)" : "var(--green-950)",
                    border: mine ? 0 : "1px solid var(--neutral-100)",
                  }}
                >
                  {showName && <p className="t-label-sm c-700">{shortName(m.sender.name)}</p>}
                  <p className="t-body" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                    {m.body}
                  </p>
                  <p className="t-caption" style={{ alignSelf: "flex-end", opacity: 0.6 }}>
                    {hhmm(m.createdAt)}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
        {messages && !messages.length && <p className="empty">Say hello 👋</p>}
        <div ref={bottom} />
      </div>

      <form onSubmit={send} className="row g8" style={{ position: "sticky", bottom: 0, background: "var(--neutral-0)", borderTop: "1px solid var(--neutral-100)", padding: "10px 12px calc(10px + env(safe-area-inset-bottom))" }}>
        <input className="input grow" value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message…" aria-label="Message" maxLength={4000} style={{ borderRadius: 999 }} />
        <button className="icon-btn" style={{ background: "var(--green-950)", color: "var(--neutral-0)", width: 44, height: 44 }} aria-label="Send" disabled={sending || !text.trim()}>
          <Icon name="Send" size={18} />
        </button>
      </form>
    </div>
  );
}

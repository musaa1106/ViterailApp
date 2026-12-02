import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Avatar, ErrorBox, Loading, Tag, Toast } from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { shortName, timeAgo } from "../lib/format";
import { useApi, useToast } from "../lib/hooks";
import type { Thread, UserCard } from "../lib/types";

interface Post {
  id: string;
  body: string;
  createdAt: string;
  author: UserCard;
}

/** Thread page (opened from a Forum Row). */
export default function ThreadPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const { data, error, loading, reload } = useApi<{ thread: Thread & { channel: { slug: string; name: string } }; posts: { items: Post[] } }>(`/threads/${id}?limit=100`);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const { toast, show } = useToast();

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !data)
    return (
      <div className="page">
        <Loading height={200} />
      </div>
    );
  const t = data.thread;

  async function reply(e: FormEvent) {
    e.preventDefault();
    if (!user) return nav(`/login?next=/threads/${id}&to=Community`);
    if (!text.trim()) return;
    setBusy(true);
    try {
      await api(`/threads/${id}/posts`, { body: { body: text.trim() } });
      setText("");
      reload();
    } catch (err) {
      show(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page" style={{ paddingTop: 24 }}>
      <Link to={`/community/${t.channel.slug}`} className="row g6 t-label-sm c-600">
        <Icon name="Arrow" size={16} style={{ transform: "rotate(180deg)" }} /> {t.channel.name}
      </Link>
      <article className="card card-24">
        <div className="row g8 wrap">
          {t.pinned && <Tag tone="dark">Pinned</Tag>}
          <Tag tone="mint">{t.affects === "BOTH" ? "Runners & cyclists" : t.affects === "RUNNERS" ? "Runners" : "Cyclists"}</Tag>
          {t.locked && <Tag>Locked</Tag>}
        </div>
        <h1 className="t-h2">{t.title}</h1>
        <div className="row g10">
          <Avatar name={t.author.name} url={t.author.avatarUrl} size={32} />
          <p className="t-caption c-600">
            {shortName(t.author.name)} · {timeAgo(t.createdAt)}
          </p>
        </div>
        <p className="t-body" style={{ whiteSpace: "pre-wrap" }}>
          {t.body}
        </p>
        {t.route && (
          <Link to={`/routes/${t.route.slug}`} className="row g6 t-label-sm c-700">
            <Icon name="Route" size={16} /> {t.route.name}
          </Link>
        )}
      </article>

      <h2 className="t-h3">
        {data.posts.items.length} {data.posts.items.length === 1 ? "reply" : "replies"}
      </h2>
      {data.posts.items.map((p) => (
        <div key={p.id} className="row g12" style={{ alignItems: "flex-start" }}>
          <Avatar name={p.author.name} url={p.author.avatarUrl} size={36} />
          <div className="stack g4 grow card" style={{ padding: "12px 14px", gap: 4 }}>
            <div className="row g8">
              <p className="t-label-sm">{shortName(p.author.name)}</p>
              <p className="t-caption c-600">{timeAgo(p.createdAt)}</p>
            </div>
            <p className="t-body" style={{ whiteSpace: "pre-wrap" }}>
              {p.body}
            </p>
          </div>
        </div>
      ))}

      {t.locked ? (
        <p className="empty">This thread is locked.</p>
      ) : (
        <form onSubmit={reply} className="stack g10">
          <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={user ? "Write a reply…" : "Log in to reply"} maxLength={8000} aria-label="Reply" />
          <button className="btn btn-dark" style={{ alignSelf: "flex-end" }} disabled={busy}>
            Reply <Icon name="Send" size={16} />
          </button>
        </form>
      )}
      <Toast text={toast} />
    </div>
  );
}

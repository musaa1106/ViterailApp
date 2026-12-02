import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import messagesButton from "../assets/art/messages-button.svg";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useLiveEvents } from "../lib/hooks";
import { Icon, type IconName } from "./Icon";
import { Avatar, BareSheet, Toast } from "./ui";

/** Figma: Mobile Navbar — Role=Guest / Member / Moderator. */
export function Navbar() {
  const { user, isModerator } = useAuth();
  const nav = useNavigate();
  const [menu, setMenu] = useState(false);
  const [unread, setUnread] = useState(0);
  const [modCount, setModCount] = useState(0);
  const [notes, setNotes] = useState(0);
  const [popup, setPopup] = useState<string | null>(null);
  const loc = useLocation();

  const refresh = useCallback(() => {
    if (!user) return;
    api<{ unreadTotal: number }>("/conversations")
      .then((r) => setUnread(r.unreadTotal))
      .catch(() => {});
    api<{ unread: number }>("/me/notifications", { query: { limit: 1 } })
      .then((r) => setNotes(r.unread))
      .catch(() => {});
    if (isModerator)
      api<{ total: number }>("/mod/queue", { query: { limit: 1 } })
        .then((r) => setModCount(r.total))
        .catch(() => {});
  }, [user, isModerator]);
  useEffect(() => {
    refresh();
  }, [refresh, loc.pathname]);
  useLiveEvents((e) => {
    if (e.type === "message") setUnread((n) => n + 1);
    if (e.type === "notification" && e.notification.type !== "NEW_MESSAGE") {
      setNotes((n) => n + 1);
      if (loc.pathname !== "/notifications") setPopup(e.notification.title);
    }
  }, !!user);
  useEffect(() => {
    const cleared = () => setNotes(0);
    window.addEventListener("viterail:notifications-read", cleared);
    return () => window.removeEventListener("viterail:notifications-read", cleared);
  }, []);
  useEffect(() => {
    if (!popup) return;
    const t = setTimeout(() => setPopup(null), 4000);
    return () => clearTimeout(t);
  }, [popup]);

  return (
    <>
      <header className="navbar">
        <button className="logo" onClick={() => nav("/")} aria-label="Viterail home">
          LOGO
        </button>
        <div className="actions">
          <button className="nav-circle" aria-label="Search routes" onClick={() => nav("/explore?view=list&focus=search")}>
            <Icon name="Search" size={20} />
          </button>
          {!user ? (
            <>
              <Link to="/register" className="btn btn-primary" style={{ padding: "10px 16px" }}>
                Sign up
              </Link>
              <button className="nav-circle" aria-label="Menu" onClick={() => setMenu(true)}>
                <Icon name="Menu" size={20} />
              </button>
            </>
          ) : (
            <>
              {isModerator && (
                <button className="nav-circle" aria-label={`Moderation, ${modCount} waiting`} onClick={() => nav("/mod")}>
                  <Icon name="Shield" size={20} />
                  {modCount > 0 && <span className="badge">{modCount > 99 ? "99+" : modCount}</span>}
                </button>
              )}
              <button className="nav-msg" aria-label={unread ? `Messages, ${unread} unread` : "Messages"} onClick={() => nav("/messages")}>
                <img src={messagesButton} alt="" />
                {/* The design's Messages button includes its "Unread Dot" (cx 30, cy 12, r 4); cover it when nothing is unread. */}
                {!unread && <span style={{ position: "absolute", left: 25.5, top: 7.5, width: 9, height: 9, borderRadius: "50%", background: "var(--green-700)" }} />}
              </button>
              <button className="avatar nav-avatar" aria-label={notes ? `Account menu, ${notes} new notifications` : "Account menu"} onClick={() => setMenu(true)} style={{ background: "var(--green-500)", position: "relative" }}>
                <Avatar name={user.name} url={user.avatarUrl} size={36} />
                {notes > 0 && <span className="badge">{notes > 99 ? "99+" : notes}</span>}
              </button>
            </>
          )}
        </div>
      </header>
      {menu && <AccountMenu onClose={() => setMenu(false)} modCount={modCount} notes={notes} />}
      {popup && (
        <button onClick={() => (setPopup(null), nav("/notifications"))} style={{ all: "unset", cursor: "pointer" }} aria-label={`New notification: ${popup}. Open notifications`}>
          <Toast text={popup} />
        </button>
      )}
    </>
  );
}

/** Figma: Overlay — Account Menu (Member / Moderator); guests get sign-in links. */
function AccountMenu({ onClose, modCount, notes }: { onClose: () => void; modCount: number; notes: number }) {
  const { user, isModerator, logout } = useAuth();
  const nav = useNavigate();
  const go = (to: string) => {
    onClose();
    nav(to);
  };
  const loc = useLocation();
  const item = (icon: IconName, label: string, to: string, badge?: number) => (
    <button className={`menu-item ${loc.pathname === to ? "active" : ""}`} onClick={() => go(to)}>
      <Icon name={icon} size={22} />
      <span className="grow">{label}</span>
      {!!badge && <span className="unread">{badge}</span>}
    </button>
  );
  return (
    <BareSheet onClose={onClose} label="Account menu">
      {user ? (
        <>
          <div className="row g12" style={{ padding: "0 12px 12px", borderBottom: "1px solid var(--neutral-100)" }}>
            <Avatar name={user.name} url={user.avatarUrl} size={40} />
            <div className="stack g2">
              <p className="t-label">{user.name}</p>
              <p className="t-caption c-600">
                {user.role === "ADMIN" ? "Admin" : user.role === "MODERATOR" ? "Moderator" : "Member"} · {user.regency ?? "Yogyakarta"}
              </p>
            </div>
          </div>
          {isModerator && (
            <>
              {item("Shield", "Moderation dashboard", "/mod", modCount)}
              {item("Flag", "Route review queue", "/mod/queue")}
              <div className="divider" />
            </>
          )}
          {item("Mail", "Notifications", "/notifications", notes)}
          {item("Users", "My profile", "/profile")}
          {item("Bookmark", "My routes", "/profile?tab=routes")}
          {item("Clock", "Activity history", "/profile?tab=history")}
          {item("Sliders", "Settings", "/profile?tab=settings")}
          <div className="divider" />
          <button
            className="menu-item"
            onClick={() => {
              logout();
              go("/");
            }}
          >
            <Icon name="Lock" size={22} />
            Log out
          </button>
        </>
      ) : (
        <>
          {item("Map", "Explore routes", "/explore")}
          {item("Chat", "Community", "/community")}
          <div className="divider" />
          {item("Lock", "Log in", "/login")}
          {item("Users", "Create an account", "/register")}
        </>
      )}
    </BareSheet>
  );
}

/** Figma: Mobile Tab Bar. */
export function TabBar() {
  const tab = (to: string, icon: IconName, label: string, end = false) => (
    <NavLink to={to} end={end} className={({ isActive }) => (isActive ? "active" : "")}>
      <Icon name={icon} size={24} />
      {label}
    </NavLink>
  );
  return (
    <nav className="tabbar" aria-label="Main">
      {tab("/", "Home", "Home", true)}
      {tab("/explore", "Map", "Explore")}
      <NavLink to="/contribute" className={({ isActive }) => (isActive ? "active" : "")}>
        <span className="plus">
          <Icon name="Plus" size={18} />
        </span>
        Contribute
      </NavLink>
      {tab("/community", "Chat", "Community")}
      {tab("/profile", "Users", "Profile")}
    </nav>
  );
}

/** Page frame: navbar on top, optional tab bar at the bottom. */
export function Shell({ children, tabs = true, navbar = true }: { children: ReactNode; tabs?: boolean; navbar?: boolean }) {
  const loc = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  return (
    <div className={`app ${tabs ? "has-tabbar" : ""}`}>
      {navbar && <Navbar />}
      <main className="app-main">{children}</main>
      {tabs && <TabBar />}
    </div>
  );
}

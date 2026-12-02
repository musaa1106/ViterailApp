import type { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Shell } from "./components/Shell";
import { useAuth } from "./lib/auth";
import Community from "./pages/Community";
import { ContributeConfirm, ContributeDetails, ContributeStart } from "./pages/Contribute";
import ContributeQuick from "./pages/ContributeQuick";
import Notifications from "./pages/Notifications";
import Directions from "./pages/Directions";
import Explore from "./pages/Explore";
import Home from "./pages/Home";
import Landing from "./pages/Landing";
import LiveSession from "./pages/LiveSession";
import Login from "./pages/Login";
import { Chat, Inbox } from "./pages/Messages";
import { ModDashboard, ModQueue } from "./pages/Moderation";
import Profile from "./pages/Profile";
import RouteDetail from "./pages/RouteDetail";
import SessionSummary from "./pages/SessionSummary";
import ThreadPage from "./pages/Thread";

/** Signed-in only: guests go to Log in with a note about where they were heading (12 Login "Return Notice"). */
function RequireAuth({ children, role, label }: { children: ReactNode; role?: "moderator"; label?: string }) {
  const { user, ready, isModerator } = useAuth();
  const loc = useLocation();
  if (!ready) return null;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}${label ? `&to=${encodeURIComponent(label)}` : ""}`} replace />;
  if (role === "moderator" && !isModerator) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function HomeOrLanding() {
  const { user, ready } = useAuth();
  if (!ready) return null;
  return user ? (
    <Shell>
      <Home />
    </Shell>
  ) : (
    <Shell tabs={false}>
      <Landing />
    </Shell>
  );
}

const tabs = (el: ReactNode) => <Shell>{el}</Shell>;
const plain = (el: ReactNode) => <Shell tabs={false}>{el}</Shell>;
const auth = (el: ReactNode, label?: string) => <RequireAuth label={label}>{el}</RequireAuth>;

export default function App() {
  const { user } = useAuth();
  const withTabs = user ? tabs : plain;
  return (
    <Routes>
      <Route path="/" element={<HomeOrLanding />} />
      <Route path="/login" element={<Login mode="login" />} />
      <Route path="/register" element={<Login mode="register" />} />

      <Route path="/explore" element={withTabs(<Explore />)} />
      <Route path="/routes/:slug" element={withTabs(<RouteDetail />)} />
      <Route path="/routes/:slug/directions" element={auth(plain(<Directions />), "Navigation")} />
      <Route path="/session" element={auth(<LiveSession />, "Navigation")} />
      <Route path="/sessions/:id" element={auth(plain(<SessionSummary />))} />

      <Route path="/community" element={withTabs(<Community />)} />
      <Route path="/community/:channel" element={withTabs(<Community />)} />
      <Route path="/threads/:id" element={withTabs(<ThreadPage />)} />
      <Route path="/messages" element={auth(tabs(<Inbox />), "Messages")} />
      <Route path="/messages/:id" element={auth(plain(<Chat />), "Messages")} />

      <Route path="/contribute" element={auth(tabs(<ContributeStart />), "Contribute")} />
      <Route path="/contribute/:kind" element={auth(plain(<ContributeQuick />), "Contribute")} />
      <Route path="/contribute/:jobId/confirm" element={auth(plain(<ContributeConfirm />), "Contribute")} />
      <Route path="/contribute/:jobId/details" element={auth(plain(<ContributeDetails />), "Contribute")} />

      <Route path="/profile" element={auth(tabs(<Profile />), "your profile")} />
      <Route path="/notifications" element={auth(tabs(<Notifications />), "your notifications")} />

      <Route path="/mod" element={<RequireAuth role="moderator">{tabs(<ModDashboard />)}</RequireAuth>} />
      <Route path="/mod/queue" element={<RequireAuth role="moderator">{tabs(<ModQueue />)}</RequireAuth>} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

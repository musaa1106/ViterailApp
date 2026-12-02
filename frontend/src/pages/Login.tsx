import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Field, Tabs } from "../components/ui";
import { ApiError, api, errorMessage, fieldError } from "../lib/api";
import { useAuth } from "../lib/auth";

/** 12 Login / 12b Register — Mobile. */
export default function Login({ mode }: { mode: "login" | "register" }) {
  const { login, register } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get("next") || "/";
  const target = params.get("to");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [resetSent, setResetSent] = useState(false);
  const isLogin = mode === "login";
  const keep = params.toString() ? `?${params.toString()}` : "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (isLogin) await login(email, password);
      else await register(name, email, password);
      nav(next, { replace: true });
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }

  async function forgot() {
    if (!email) return setErr(new ApiError(400, "VALIDATION", "Enter your email first, then tap “Forgot password?”."));
    try {
      await api("/auth/forgot-password", { body: { email } });
      setResetSent(true);
    } catch (e) {
      setErr(e);
    }
  }

  async function demo(addr: string) {
    setBusy(true);
    try {
      await login(addr, "viterail123");
      nav(next, { replace: true });
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }

  const generic = err && !(err instanceof ApiError && err.details) ? errorMessage(err) : null;

  return (
    <div className="app">
      <div style={{ background: "var(--green-950)", padding: "24px 20px 28px", display: "flex", flexDirection: "column", gap: 20 }}>
        <Link to="/" className="logo" style={{ alignSelf: "flex-start" }}>
          LOGO
        </Link>
        <p className="t-display c-0">Every route in Jogja, mapped by the people who run and ride it.</p>
      </div>
      <form onSubmit={submit} style={{ background: "var(--neutral-0)", flex: 1, padding: "28px 20px 32px", display: "flex", flexDirection: "column", gap: 20 }}>
        {target && (
          <div className="notice notice-mint" style={{ flexDirection: "column", gap: 12 }}>
            <Icon name="Lock" size={18} />
            {isLogin ? `Log in to continue to ${target}. We’ll take you back there after you sign in.` : `Create an account to continue to ${target}. We’ll take you back there afterwards.`}
          </div>
        )}
        <div className="stack g8">
          <h1 className="t-h1">{isLogin ? "Welcome back" : "Create your account"}</h1>
          <p className="t-body c-600">{isLogin ? "Log in to save routes, post updates and message other riders." : "Join to save routes, report conditions and ride with the community."}</p>
        </div>
        <Tabs
          tabs={[
            { value: "login", label: "Log in" },
            { value: "register", label: "Register" },
          ]}
          value={mode}
          onChange={(v) => nav(`/${v}${keep}`, { replace: true })}
        />
        {!isLogin && (
          <Field label="Full name" error={fieldError(err, "name")}>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoComplete="name" required minLength={2} />
          </Field>
        )}
        <Field label="Email" error={fieldError(err, "email")}>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required />
        </Field>
        <Field label="Password" error={fieldError(err, "password")} helper={!isLogin ? "At least 8 characters" : undefined}>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••" autoComplete={isLogin ? "current-password" : "new-password"} required minLength={isLogin ? 1 : 8} />
        </Field>
        {isLogin && (
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="muted-link" onClick={forgot}>
              Forgot password?
            </button>
          </div>
        )}
        {resetSent && <div className="notice notice-mint">If that email has an account, we’ve sent a reset link.</div>}
        {generic && (
          <div className="notice notice-error">
            <Icon name="Alert" size={16} />
            {generic}
          </div>
        )}
        <button className="btn btn-dark btn-block" disabled={busy}>
          {isLogin ? "Log in" : "Create account"}
          <Icon name="Arrow" size={18} />
        </button>
        <p className="row g6 center t-body c-600">
          {isLogin ? "New to Viterail?" : "Already have an account?"}
          <Link to={`/${isLogin ? "register" : "login"}${keep}`} className="t-label c-700">
            {isLogin ? "Create an account" : "Log in"}
          </Link>
        </p>
        {import.meta.env.DEV && (
          <div className="stack g8" style={{ background: "var(--neutral-50)", border: "1px dashed var(--neutral-100)", borderRadius: 12, padding: "14px 16px" }}>
            <p className="t-overline c-600">Prototype shortcuts (dev only)</p>
            <div className="row g16 wrap">
              <button type="button" className="row g6 muted-link" onClick={() => demo("rani@example.com")}>
                <Icon name="Users" size={16} /> Log in as member
              </button>
              <button type="button" className="row g6 muted-link" onClick={() => demo("musa@example.com")}>
                <Icon name="Shield" size={16} /> Log in as moderator
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}

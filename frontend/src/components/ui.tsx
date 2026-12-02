import { useEffect, type ReactNode } from "react";
import { mediaUrl } from "../lib/api";
import { initials } from "../lib/format";
import { Icon, type IconName } from "./Icon";

export function Tag({ tone = "neutral", children }: { tone?: "neutral" | "mint" | "warning" | "dark"; children: ReactNode }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
}

export function Avatar({ name, url, size = 40, tone = "500", ring }: { name?: string | null; url?: string | null; size?: number; tone?: "500" | "700"; ring?: boolean }) {
  const src = mediaUrl(url);
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: size >= 40 ? 14 : size >= 36 ? 13 : 12,
        background: tone === "700" ? "var(--green-700)" : "var(--green-500)",
        border: ring ? "2px solid var(--green-950)" : undefined,
      }}
    >
      {src ? <img src={src} alt="" /> : initials(name)}
    </span>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? "on" : ""}`} onClick={() => onChange(!on)} />;
}

export function Tabs<T extends string>({ tabs, value, onChange, underline }: { tabs: { value: T; label: string }[]; value: T; onChange: (v: T) => void; underline?: boolean }) {
  return (
    <div className={`tabs ${underline ? "underline" : ""}`} role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} className={`tab ${value === t.value ? "active" : ""}`} onClick={() => onChange(t.value)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function StatTile({ label, value, dark }: { label: string; value: ReactNode; dark?: boolean }) {
  return (
    <div className={`stat-tile ${dark ? "dark" : ""}`}>
      <p className={`t-caption ${dark ? "c-100" : "c-600"}`} style={dark ? { opacity: 0.8 } : undefined}>
        {label}
      </p>
      <p className="t-stat">{value}</p>
    </div>
  );
}

export function SectionTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="stack g12">
      <div className="stack g4">
        <h2 className="t-h2">{title}</h2>
        {subtitle && <p className="t-body c-600">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function CardHeader({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <div className="card-header">
      <h3 className="t-h3">{title}</h3>
      {action}
    </div>
  );
}

export function Field({ label, error, helper, children }: { label: string; error?: string; helper?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {(error || helper) && <p className={`helper ${error ? "error" : ""}`}>{error ?? helper}</p>}
    </div>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEscape(onClose);
  return (
    <div className="scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="grabber" />
        <div className="row between">
          <h2 className="t-h2">{title}</h2>
          <button className="close" onClick={onClose} aria-label="Close">
            <Icon name="Close" size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Bottom sheet without a title row (account menu). */
export function BareSheet({ onClose, children, label }: { onClose: () => void; children: ReactNode; label: string }) {
  useEscape(onClose);
  return (
    <div className="scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()} style={{ gap: 8, paddingBottom: 24 }}>
        <div className="grabber" style={{ marginBottom: 12 }} />
        {children}
      </div>
    </div>
  );
}

export function Dialog({ icon, title, children, onClose }: { icon?: IconName; title: string; children: ReactNode; onClose?: () => void }) {
  useEscape(onClose);
  return (
    <div className="scrim center" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        {icon && (
          <span className="icon-circle" style={{ width: 52, height: 52 }}>
            <Icon name={icon} size={24} />
          </span>
        )}
        <h2 className="t-h3" style={{ fontSize: 21 }}>
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}

function useEscape(fn?: () => void) {
  useEffect(() => {
    if (!fn) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && fn();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [fn]);
}

export function Stepper({ step }: { step: 1 | 2 | 3 }) {
  const steps = ["Add your path", "Confirm route", "Details"];
  return (
    <div className="stepper" aria-label={`Step ${step} of 3`}>
      {steps.map((s, i) => {
        const n = i + 1;
        const state = n < step ? "done" : n === step ? "active" : "";
        return (
          <span key={s} className="row g8">
            {i > 0 && <span className={`line ${n <= step ? "done" : ""}`} />}
            <span className={`step ${state}`}>
              <span className="n">{n < step ? <Icon name="Check" size={16} /> : n}</span>
              {s}
            </span>
          </span>
        );
      })}
    </div>
  );
}

export function Loading({ height = 120 }: { height?: number }) {
  return <div className="skeleton" style={{ height }} aria-label="Loading" />;
}

export function ErrorBox({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return (
    <div className="notice notice-error err-box">
      <Icon name="Alert" size={18} />
      <div className="stack g8 grow">
        <span>{error.message}</span>
        {onRetry && (
          <button className="muted-link" style={{ color: "var(--warning-700)", textAlign: "left" }} onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    </div>
  );
}

export function Toast({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="toast" role="status">
      <Icon name="Check" size={18} color="var(--green-100)" />
      {text}
    </div>
  );
}

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="row g2" aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Icon key={i} name="Star" size={size} color={i <= Math.round(value) ? "var(--green-700)" : "var(--neutral-100)"} />
      ))}
    </span>
  );
}

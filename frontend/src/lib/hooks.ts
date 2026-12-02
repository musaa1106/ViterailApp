import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE, api, tokenStore } from "./api";

/** Load data from the API; re-runs when `key` changes. `reload()` refetches, `setData` updates optimistically. */
export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    api<T>(path, { signal: ctrl.signal })
      .then((d) => setData(d))
      .catch((e: Error) => e.name !== "AbortError" && setError(e))
      .finally(() => !ctrl.signal.aborted && setLoading(false));
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload, setData };
}

export type LiveEvent =
  | { type: "message"; conversationId: string; message: import("./types").Message }
  | { type: "notification"; notification: { id: string; type: string; title: string; body: string } }
  | { type: "hazard"; routeId: string; report: import("./types").Condition };

/**
 * Server-Sent Events from GET /api/events (new messages, notifications, hazard banners).
 * EventSource can't send headers, so the token goes in ?access_token= (the backend accepts it there).
 */
export function useLiveEvents(onEvent: (e: LiveEvent) => void, enabled = true) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => {
    const token = tokenStore.get();
    if (!enabled || !token || typeof EventSource === "undefined") return;
    const es = new EventSource(`${API_BASE}/events?access_token=${encodeURIComponent(token)}`);
    const relay = (ev: MessageEvent) => {
      try {
        handler.current(JSON.parse(ev.data));
      } catch {
        /* ignore malformed events */
      }
    };
    for (const t of ["message", "notification", "hazard"]) es.addEventListener(t, relay as EventListener);
    return () => es.close();
  }, [enabled]);
}

/** Brief confirmation toast. */
export function useToast() {
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);
  return { toast, show: setToast };
}

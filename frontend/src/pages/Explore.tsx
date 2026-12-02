import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Marker, TileLayer, useMap } from "react-leaflet";
import { Icon } from "../components/Icon";
import { RouteRow } from "../components/RouteCard";
import { RouteMap, divIcon } from "../components/RouteMap";
import { ErrorBox, Loading, Sheet, Tag } from "../components/ui";
import { ACTIVITY_LABEL, LIGHTING_LABEL, SURFACE_LABEL, SURFACE_LINE, TRAFFIC_LABEL, difficulty, km } from "../lib/format";
import { useApi } from "../lib/hooks";
import type { Activity, RouteCardData, Surface } from "../lib/types";
import { haversineKm } from "./Directions";
import { YOGYA } from "../components/RouteMap";

const SORTS = { popular: "Most popular", rating: "Top rated", distance: "Shortest", newest: "Newest", nearest: "Nearest" } as const;
const ELEVATION = { FLAT: "Flat", ROLLING: "Rolling", HILLY: "Hilly", MOUNTAIN: "Mountain" } as const;
const DISTANCES: { label: string; min?: number; max?: number }[] = [
  { label: "Under 10 km", max: 10 },
  { label: "10–20 km", min: 10, max: 20 },
  { label: "20–40 km", min: 20, max: 40 },
  { label: "40 km+", min: 40 },
];
const csv = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);

/** 02 Explore — Map View and 03 Explore — List View. Filters live in the URL. */
export default function Explore() {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "list" ? "list" : "map";
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  // Once the map has centred on the rider, stop auto-fitting it to all routes.
  const [located, setLocated] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const sort = (params.get("sort") ?? "popular") as keyof typeof SORTS;

  const query = useMemo(() => {
    const q = new URLSearchParams();
    for (const k of ["q", "activity", "surface", "traffic", "lighting", "elevation", "minKm", "maxKm", "regency"]) {
      const v = params.get(k);
      if (v) q.set(k, v);
    }
    q.set("sort", sort);
    if (sort === "nearest" && coords) {
      q.set("lat", String(coords.lat));
      q.set("lng", String(coords.lng));
    }
    q.set("includePath", "true");
    q.set("limit", "50");
    return q.toString();
  }, [params, sort, coords]);
  const { data, error, loading, reload } = useApi<{ total: number; items: RouteCardData[] }>(`/routes?${query}`);

  useEffect(() => {
    if (params.get("focus") === "search") searchRef.current?.focus();
  }, [params]);

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
    next.delete("focus");
    setParams(next, { replace: true });
  };
  const toggleCsv = (key: string, value: string) => {
    const cur = csv(params.get(key));
    update({ [key]: (cur.includes(value) ? cur.filter((c) => c !== value) : [...cur, value]).join(",") || null });
  };

  // Active filter chips ("Road biking ×", "20–40 km ×", …)
  const chips: { label: string; clear: () => void }[] = [];
  csv(params.get("activity")).forEach((a) => chips.push({ label: ACTIVITY_LABEL[a as Activity] ?? a, clear: () => toggleCsv("activity", a) }));
  const dist = DISTANCES.find((d) => String(d.min ?? "") === (params.get("minKm") ?? "") && String(d.max ?? "") === (params.get("maxKm") ?? ""));
  if (params.get("minKm") || params.get("maxKm")) chips.push({ label: dist?.label ?? `${params.get("minKm") ?? 0}–${params.get("maxKm") ?? "∞"} km`, clear: () => update({ minKm: null, maxKm: null }) });
  csv(params.get("elevation")).forEach((e) => chips.push({ label: ELEVATION[e as keyof typeof ELEVATION] ?? e, clear: () => toggleCsv("elevation", e) }));
  csv(params.get("surface")).forEach((s) => chips.push({ label: SURFACE_LABEL[s as keyof typeof SURFACE_LABEL] ?? s, clear: () => toggleCsv("surface", s) }));
  csv(params.get("traffic")).forEach((t) => chips.push({ label: TRAFFIC_LABEL[t as keyof typeof TRAFFIC_LABEL] ?? t, clear: () => toggleCsv("traffic", t) }));
  csv(params.get("lighting")).forEach((l) => chips.push({ label: LIGHTING_LABEL[l as keyof typeof LIGHTING_LABEL] ?? l, clear: () => toggleCsv("lighting", l) }));
  if (params.get("regency")) chips.push({ label: params.get("regency")!, clear: () => update({ regency: null }) });
  if (params.get("q")) chips.push({ label: `“${params.get("q")}”`, clear: () => update({ q: null }) });

  const items = data?.items ?? [];
  const current = items.find((r) => r.id === selected) ?? null;
  const clearAll = () => setParams(new URLSearchParams(view === "list" ? { view: "list" } : {}), { replace: true });
  const noMatches = !!data && !items.length && (
    <div className="stack g12" style={{ alignItems: "center", textAlign: "center" }}>
      <p className="t-label">No routes found</p>
      <p className="t-caption c-600">{chips.length ? "Nothing matches these filters." : "There are no routes here yet."}</p>
      {chips.length > 0 && (
        <button className="btn btn-dark" onClick={clearAll}>
          <Icon name="Close" size={16} /> Clear filters
        </button>
      )}
    </div>
  );

  const viewToggle = (
    <div className="segmented" role="tablist" aria-label="View">
      <button className={view === "map" ? "active" : ""} onClick={() => update({ view: null })}>
        <Icon name="Map" size={16} /> Map
      </button>
      <button className={view === "list" ? "active" : ""} onClick={() => update({ view: "list" })}>
        <Icon name="List" size={16} /> List
      </button>
    </div>
  );

  const chipRow = (
    <>
      <button className="chip filter-chip" onClick={() => setFiltersOpen(true)}>
        <Icon name="Sliders" size={14} /> Filters
      </button>
      {chips.map((c) => (
        <button key={c.label} className="chip filter-chip" onClick={c.clear} aria-label={`Remove filter ${c.label}`}>
          {c.label} <Icon name="Close" size={14} />
        </button>
      ))}
    </>
  );

  const sheet = filtersOpen && (
    <FilterSheet
      params={params}
      onClose={() => setFiltersOpen(false)}
      toggleCsv={toggleCsv}
      update={update}
      total={data?.total}
      onNearest={() =>
        navigator.geolocation?.getCurrentPosition(
          (p) => {
            setCoords({ lat: p.coords.latitude, lng: p.coords.longitude });
            update({ sort: "nearest" });
          },
          () => update({ sort: "popular" }),
        )
      }
    />
  );

  if (view === "list") {
    return (
      <div className="stack g16" style={{ padding: "32px 16px" }}>
        <form
          className="row g8"
          onSubmit={(e) => {
            e.preventDefault();
            update({ q: searchRef.current?.value.trim() || null });
          }}
        >
          <div className="row g8 grow" style={{ background: "var(--neutral-0)", border: "1px solid var(--neutral-100)", borderRadius: 999, padding: "0 16px" }}>
            <Icon name="Search" size={18} color="var(--neutral-600)" />
            <input ref={searchRef} defaultValue={params.get("q") ?? ""} className="grow" placeholder="Search routes, areas or streets" aria-label="Search routes" style={{ border: 0, outline: 0, background: "none", padding: "12px 0", fontSize: 15 }} />
          </div>
        </form>
        <div className="stack g12">
          <h1 className="t-h2">{loading && !data ? "Finding routes…" : `${data?.total ?? 0} route${data?.total === 1 ? "" : "s"} ${chips.length ? "match your filters" : "in Yogyakarta"}`}</h1>
          <div className="row g12 wrap">
            <SortButton sort={sort} onChange={(s) => update({ sort: s === "popular" ? null : s })} />
            {viewToggle}
          </div>
        </div>
        <div className="row g8 wrap">
          {chipRow}
          {chips.length > 0 && (
            <button className="muted-link" onClick={clearAll}>
              Clear all
            </button>
          )}
        </div>
        {error && <ErrorBox error={error} onRetry={reload} />}
        {loading && !data && [0, 1, 2].map((i) => <Loading key={i} height={98} />)}
        {items.map((r) => (
          <RouteRow key={r.id} route={r} />
        ))}
        {noMatches && <div className="empty">{noMatches}</div>}
        {sheet}
      </div>
    );
  }

  // Map view: map fills the space between navbar and tab bar.
  return (
    <div style={{ position: "relative", height: "calc(100dvh - var(--navbar-h) - var(--tabbar-h))" }}>
      <div className="map-box" style={{ position: "absolute", inset: 0, borderRadius: 0 }}>
        <RouteMap
          lines={items
            .filter((r) => (r.path ?? r.previewPath)?.length)
            .map((r) => ({
              id: r.id,
              path: (r.path ?? r.previewPath)!,
              color: SURFACE_LINE[r.surface],
              weight: r.id === selected ? 7 : 4,
              dashed: !!selected && r.id !== selected,
              endpoints: r.id === selected,
              onClick: () => setSelected(r.id),
            }))}
          fit={current ? (current.path ?? current.previewPath ?? undefined) : located ? [] : undefined}
        >
          <MapControls onLocated={() => setLocated(true)} />
        </RouteMap>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 12, zIndex: 500, pointerEvents: "none" }} className="stack g12">
        <div className="row g8" style={{ overflowX: "auto", padding: "0 12px", pointerEvents: "auto", scrollbarWidth: "none" }}>
          {chipRow}
        </div>
        <div style={{ padding: "0 14px", pointerEvents: "auto", alignSelf: "flex-start" }}>{viewToggle}</div>
      </div>
      {error && (
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 500 }}>
          <ErrorBox error={error} onRetry={reload} />
        </div>
      )}
      {!current && (
        <div className="map-legend" style={{ position: "absolute", left: 12, bottom: noMatches ? 16 : 64, zIndex: 500 }} aria-label="Line colour shows the main surface">
          {(Object.keys(SURFACE_LINE) as Surface[]).map((s) => (
            <span key={s}>
              <i style={{ background: SURFACE_LINE[s] }} /> {SURFACE_LABEL[s]}
            </span>
          ))}
        </div>
      )}
      {noMatches && (
        <div className="card" style={{ position: "absolute", left: 24, right: 24, top: "38%", zIndex: 500, boxShadow: "var(--shadow-card)" }}>
          {noMatches}
        </div>
      )}
      {!current && data && items.length > 0 && (
        <button className="chip" style={{ position: "absolute", left: "50%", transform: "translateX(-50%)", bottom: 16, zIndex: 500, boxShadow: "var(--shadow-card)" }} onClick={() => update({ view: "list" })}>
          <Icon name="List" size={16} /> {data.total} routes · tap a line to preview
        </button>
      )}
      {current && (
        <div className="card" style={{ position: "absolute", left: 12, right: 12, bottom: 0, zIndex: 500, borderRadius: "16px 16px 0 0", padding: "16px 16px 20px", boxShadow: "var(--shadow-card)" }}>
          <div className="row between">
            <div className="row g8">
              <Tag tone="dark">{ACTIVITY_LABEL[current.activityType]}</Tag>
              <Tag tone="mint">{difficulty(current)}</Tag>
            </div>
            <button className="close" style={{ width: 32, height: 32, border: 0, borderRadius: 999, background: "var(--neutral-50)", cursor: "pointer" }} aria-label="Close preview" onClick={() => setSelected(null)}>
              <Icon name="Close" size={16} />
            </button>
          </div>
          <p className="t-h3" style={{ fontSize: 19 }}>
            {current.name}
          </p>
          <div className="row g16 t-label-sm">
            <span className="row g6">
              <Icon name="Route" size={16} /> {km(current.distanceKm)}
            </span>
            <span className="row g6">
              <Icon name="Elevation" size={16} /> {Math.round(current.elevationGainM)} m
            </span>
            <span className="row g6">
              <Icon name="Star" size={16} color="var(--green-700)" /> {current.rating?.toFixed(1) ?? "New"}
            </span>
          </div>
          <Link to={`/routes/${current.slug}`} className="btn btn-dark btn-block">
            View route <Icon name="Arrow" size={18} />
          </Link>
        </div>
      )}
      {sheet}
    </div>
  );
}

/** Zoom in, locate me, layers — the floating controls on 02. */
function MapControls({ onLocated }: { onLocated: () => void }) {
  const map = useMap();
  const [me, setMe] = useState<[number, number] | null>(null);
  const [detailed, setDetailed] = useState(false);
  // On open, centre on the rider (asks for location permission the first time). Riders far from
  // Yogyakarta keep the overview of all routes, since there'd be nothing near them.
  useEffect(() => {
    navigator.geolocation?.getCurrentPosition(
      (p) => {
        const ll: [number, number] = [p.coords.latitude, p.coords.longitude];
        setMe(ll);
        if (haversineKm(ll, YOGYA) > 60) return;
        onLocated();
        map.setView(ll, 14);
      },
      () => {},
      { maximumAge: 60_000, timeout: 10_000 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);
  return (
    <>
      <div className="stack g8" style={{ position: "absolute", right: 12, top: 108, zIndex: 500 }}>
        <button className="map-fab" aria-label="Zoom in" onClick={() => map.zoomIn()}>
          <Icon name="Plus" size={20} />
        </button>
        <button
          className="map-fab"
          aria-label="Show my location"
          onClick={() =>
            navigator.geolocation?.getCurrentPosition((p) => {
              const ll: [number, number] = [p.coords.latitude, p.coords.longitude];
              setMe(ll);
              map.flyTo(ll, 14);
            })
          }
        >
          <Icon name="Locate" size={20} />
        </button>
        <button className="map-fab" aria-label={detailed ? "Switch to simple map" : "Switch to detailed street map"} aria-pressed={detailed} onClick={() => setDetailed((d) => !d)}>
          <Icon name="Layers" size={20} color={detailed ? "var(--green-500)" : undefined} />
        </button>
      </div>
      {detailed && <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' zIndex={2} className="tiles-raw" />}
      {me && <Marker position={me} icon={divIcon("dot-me light", "", 22)} />}
    </>
  );
}

function SortButton({ sort, onChange }: { sort: keyof typeof SORTS; onChange: (s: keyof typeof SORTS) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: "relative" }}>
      <button className="chip" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} style={{ padding: "10px 14px" }}>
        Sort: {SORTS[sort]} <Icon name="Straight" size={14} />
      </button>
      {open && (
        <div className="card" role="listbox" style={{ position: "absolute", top: 46, left: 0, zIndex: 20, padding: 6, gap: 0, boxShadow: "var(--shadow-card)", minWidth: 180 }}>
          {(Object.keys(SORTS) as (keyof typeof SORTS)[])
            .filter((s) => s !== "nearest")
            .map((s) => (
              <button
                key={s}
                role="option"
                aria-selected={s === sort}
                className={`menu-item ${s === sort ? "active" : ""}`}
                onClick={() => {
                  onChange(s);
                  setOpen(false);
                }}
              >
                {SORTS[s]}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

function FilterSheet({
  params,
  onClose,
  toggleCsv,
  update,
  total,
  onNearest,
}: {
  params: URLSearchParams;
  onClose: () => void;
  toggleCsv: (k: string, v: string) => void;
  update: (p: Record<string, string | null>) => void;
  total?: number;
  onNearest: () => void;
}) {
  const nav = useNavigate();
  const has = (k: string, v: string) => csv(params.get(k)).includes(v);
  const group = (title: string, key: string, options: Record<string, string>) => (
    <div className="stack g10">
      <p className="t-label">{title}</p>
      <div className="row g8 wrap">
        {Object.entries(options).map(([v, l]) => (
          <button key={v} className={`chip ${has(key, v) ? "selected" : ""}`} onClick={() => toggleCsv(key, v)}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <Sheet title="Filter routes" onClose={onClose}>
      {group("Activity", "activity", ACTIVITY_LABEL)}
      <div className="stack g10">
        <p className="t-label">Distance</p>
        <div className="row g8 wrap">
          {DISTANCES.map((d) => {
            const on = (params.get("minKm") ?? "") === String(d.min ?? "") && (params.get("maxKm") ?? "") === String(d.max ?? "");
            return (
              <button key={d.label} className={`chip ${on ? "selected" : ""}`} onClick={() => update(on ? { minKm: null, maxKm: null } : { minKm: d.min != null ? String(d.min) : null, maxKm: d.max != null ? String(d.max) : null })}>
                {d.label}
              </button>
            );
          })}
        </div>
      </div>
      {group("Elevation", "elevation", ELEVATION)}
      {group("Surface", "surface", SURFACE_LABEL)}
      {group("Traffic", "traffic", TRAFFIC_LABEL)}
      {group("Lighting", "lighting", LIGHTING_LABEL)}
      <button className="chip" style={{ alignSelf: "flex-start" }} onClick={onNearest}>
        <Icon name="Locate" size={16} /> Sort by nearest to me
      </button>
      <div className="btn-row">
        <button className="btn btn-outline-light" onClick={() => nav("/explore" + (params.get("view") === "list" ? "?view=list" : ""), { replace: true })}>
          Clear all
        </button>
        <button className="btn btn-dark" onClick={onClose}>
          Show {total ?? ""} routes
        </button>
      </div>
    </Sheet>
  );
}

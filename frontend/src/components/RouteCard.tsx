import { Link } from "react-router-dom";
import { mediaUrl } from "../lib/api";
import { ACTIVITY_LABEL, SURFACE_LABEL, difficulty, km, timeAgo } from "../lib/format";
import type { RouteCardData } from "../lib/types";
import { Icon } from "./Icon";
import { RouteThumb } from "./RouteThumb";
import { Tag } from "./ui";

/** Figma: Route Card (300 px wide in horizontal lists). */
export function RouteCard({ route, region, width = 300 }: { route: RouteCardData; region?: string; width?: number | string }) {
  const cover = mediaUrl(route.coverPhotoUrl);
  const cond = route.latestCondition;
  return (
    <Link to={`/routes/${route.slug}`} className="route-card" style={{ width }}>
      <div className="media">
        {cover ? <img src={cover} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <RouteThumb path={route.previewPath ?? route.path} />}
        <Tag tone="dark">{ACTIVITY_LABEL[route.activityType]}</Tag>
      </div>
      <div className="body">
        <div className="stack g4">
          <p className="t-h3">{route.name}</p>
          <p className="row g4 t-caption c-600">
            <Icon name="Pin" size={14} />
            {region ?? `${route.area} · ${route.regency}`}
          </p>
        </div>
        <div className="row g16 wrap">
          <span className="row g6 t-label-sm">
            <Icon name="Route" size={16} />
            {km(route.distanceKm)}
          </span>
          <span className="row g6 t-label-sm">
            <Icon name="Elevation" size={16} />
            {Math.round(route.elevationGainM)} m gain
          </span>
          <Tag>{SURFACE_LABEL[route.surface]}</Tag>
        </div>
        {cond && (
          <div className="row g8 t-caption c-warn" style={{ background: "var(--warning-100)", borderRadius: 10, padding: "8px 12px" }}>
            <Icon name="Alert" size={16} />
            {cond.title} · reported {timeAgo(cond.createdAt)}
          </div>
        )}
        <div className="divider" />
        <div className="row between">
          <span className="row g6">
            <Icon name="Star" size={16} color="var(--green-700)" />
            <span className="t-label">{route.rating?.toFixed(1) ?? "New"}</span>
            {route.reviewCount > 0 && <span className="t-caption c-600">({route.reviewCount} reviews)</span>}
          </span>
          <Tag tone="mint">{difficulty(route)}</Tag>
        </div>
      </div>
    </Link>
  );
}

/** Figma: Route Row Mobile — thumbnail, title, meta line, status tag stacked below. */
export function RouteRow({ route, meta, tag, to }: { route: Pick<RouteCardData, "name" | "slug"> & Partial<RouteCardData>; meta?: string; tag?: { label: string; tone: "mint" | "warning" | "neutral" | "dark" } | null; to?: string }) {
  const metaLine =
    meta ??
    [
      route.activityType && ACTIVITY_LABEL[route.activityType],
      route.distanceKm !== undefined && km(route.distanceKm),
      route.elevationGainM !== undefined && `${Math.round(route.elevationGainM)} m gain`,
      route.surface && SURFACE_LABEL[route.surface],
      route.rating ? `★ ${route.rating.toFixed(1)} (${route.reviewCount ?? 0})` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  const t = tag === undefined && route.distanceKm !== undefined ? { label: difficulty(route as RouteCardData), tone: "mint" as const } : tag;
  return (
    <Link to={to ?? `/routes/${route.slug}`} className="route-row">
      <div className="thumb">
        <RouteThumb path={route.previewPath ?? route.path} variant="row" />
      </div>
      <div className="text">
        <p className="t-h3">{route.name}</p>
        {metaLine && <p className="t-caption c-600">{metaLine}</p>}
        {t && <Tag tone={t.tone}>{t.label}</Tag>}
      </div>
    </Link>
  );
}

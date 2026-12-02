/**
 * Route import helpers behind Contribute 10a → 10c.
 *
 *  GPX   → parsed on upload; distance & elevation filled automatically.
 *  DRAWN → path supplied by the client; elevation looked up.
 */
import { elevationGainM, pathLengthKm, simplify, type LatLng } from "../lib/geo";
import { externalApisEnabled } from "./weather";

/** Optional elevation lookup (Open-Meteo elevation API, 100 points per call). */
export async function addElevation(path: LatLng[]): Promise<LatLng[]> {
  if (!externalApisEnabled() || path.every((p) => p[2] !== undefined)) return path;
  try {
    const out: LatLng[] = [];
    for (let i = 0; i < path.length; i += 100) {
      const chunk = path.slice(i, i + 100);
      const url = `https://api.open-meteo.com/v1/elevation?latitude=${chunk.map((p) => p[0].toFixed(5)).join(",")}&longitude=${chunk
        .map((p) => p[1].toFixed(5))
        .join(",")}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return path;
      const { elevation } = (await res.json()) as { elevation: number[] };
      chunk.forEach((p, j) => out.push([p[0], p[1], elevation[j]]));
    }
    return out;
  } catch {
    return path;
  }
}

export async function computePathStats(path: LatLng[]) {
  const withEle = await addElevation(simplify(path, 3));
  return {
    path: withEle,
    distanceKm: +pathLengthKm(withEle).toFixed(2),
    elevationGainM: elevationGainM(withEle),
  };
}

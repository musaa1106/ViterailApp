/**
 * Post-activity performance summary (Navigation 07), built from the session's own numbers:
 * splits, pace consistency, hardest section and active route conditions.
 */

export interface SessionFacts {
  routeName?: string;
  activityType: string;
  distanceKm: number;
  movingTimeSec: number;
  elevationGainM: number;
  avgSpeedKmh: number;
  splits: { km: number; speedKmh: number; gradePct?: number }[];
  consistencyPct: number;
  hardest?: { fromKm: number; toKm: number; avgGradePct: number; speedKmh: number };
  conditions: string[]; // active condition reports on the route
  previousBestConsistencyPct?: number;
  startedAtLocal: string; // "05:42"
}

export interface ActivitySummary {
  headline: string;
  hardestSection: string;
  paceConsistency: string;
  nextTime: string;
}

export function summarizeSession(f: SessionFacts): ActivitySummary {
  const steady = f.consistencyPct >= 85;
  const climb = f.elevationGainM > 300;
  const headline = `${steady ? "A strong, steady" : "A solid"} ${climb ? "climb" : "session"} — ${f.distanceKm.toFixed(1)} km at ${f.avgSpeedKmh.toFixed(1)} km/h average${
    f.conditions.length ? `, despite ${f.conditions[0].toLowerCase()}` : ""
  }.`;
  const hardestSection = f.hardest
    ? `Hardest section: km ${f.hardest.fromKm}–${f.hardest.toKm}, average ${f.hardest.avgGradePct.toFixed(0)}% grade — your speed dropped to ${f.hardest.speedKmh.toFixed(1)} km/h here.`
    : "No sustained hard section — the effort was spread evenly across the route.";
  const best = f.previousBestConsistencyPct;
  const paceConsistency = `Pace consistency: ${f.consistencyPct}%${
    best === undefined ? "." : f.consistencyPct > best ? " — your most even effort on this route so far." : ` (your best here is ${best}%).`
  }`;
  const startHour = Number(f.startedAtLocal.slice(0, 2));
  const nextTime =
    startHour >= 6
      ? "Next time: start 15 minutes earlier to beat the heat and the busier traffic."
      : f.hardest
        ? `Next time: ease off slightly before km ${f.hardest.fromKm} to save energy for the steepest part.`
        : "Next time: try a slightly faster first third — you had energy left at the end.";
  return { headline, hardestSection, paceConsistency, nextTime };
}

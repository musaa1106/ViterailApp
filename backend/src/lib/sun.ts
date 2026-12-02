/**
 * Sunrise / sunset (NOAA simplified algorithm). Used for "Best time today",
 * "Sunrise 05:31 · Sunset 17:52" and lighting warnings on the Route Detail page.
 */
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function sunTimes(date: Date, lat: number, lng: number) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = Math.floor((date.getTime() - start) / 86_400_000);
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1);
  const eqTime =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);
  const ha = deg(
    Math.acos(Math.cos(rad(90.833)) / (Math.cos(rad(lat)) * Math.cos(decl)) - Math.tan(rad(lat)) * Math.tan(decl)),
  );
  const midnightUtc = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const sunriseMin = 720 - 4 * (lng + ha) - eqTime;
  const sunsetMin = 720 - 4 * (lng - ha) - eqTime;
  return {
    sunrise: new Date(midnightUtc + sunriseMin * 60_000),
    sunset: new Date(midnightUtc + sunsetMin * 60_000),
  };
}

/** Format a Date as HH:MM in a fixed UTC offset (WIB = +7). */
export function hhmm(d: Date, tzOffsetHours: number) {
  const local = new Date(d.getTime() + tzOffsetHours * 3_600_000);
  return `${String(local.getUTCHours()).padStart(2, "0")}:${String(local.getUTCMinutes()).padStart(2, "0")}`;
}

/** The current calendar date in a fixed UTC offset, as a Date at that local midnight (UTC-based). */
export function localDate(now: Date, tzOffsetHours: number) {
  const local = new Date(now.getTime() + tzOffsetHours * 3_600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
}

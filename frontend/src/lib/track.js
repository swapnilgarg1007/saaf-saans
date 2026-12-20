/** Metres between two [lon, lat] points. */
export function metres(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b[1] - a[1]) * r) / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[0] - a[0]) * r) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}

/** Adds a GPS reading to the distance walked. Ignores readings that are too rough, and the jitter of standing still. */
export function addFix(track, fix) {
  const at = [fix.lon, fix.lat];
  if (fix.accuracy > 40) return track;
  if (!track.last) return { ...track, last: at, trail: [at] };
  const step = metres(track.last, at);
  return step < Math.max(4, fix.accuracy / 4) ? track : { last: at, distance: track.distance + step, trail: [...(track.trail || []), at] };
}

export const km = (m) => (m / 1000).toFixed(m < 9950 ? 2 : 1);
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** Minutes per km, like "7:30". A dash until there's enough to say. */
export const pace = (m, s) => (m < 50 ? "–" : clock(s / (m / 1000)));

export const lineLength = (line) => line.reduce((sum, p, i) => (i ? sum + metres(line[i - 1], p) : 0), 0);

/** The point `distance` metres along a line. */
export function along(line, distance) {
  let left = distance;
  for (let i = 1; i < line.length; i++) {
    const d = metres(line[i - 1], line[i]);
    if (left <= d && d > 0) return line[i].map((v, k) => line[i - 1][k] + (v - line[i - 1][k]) * (left / d));
    left -= d;
  }
  return line.at(-1);
}

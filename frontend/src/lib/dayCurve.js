import { toMinutes } from "./time.js";

/**
 * A smooth line through [x, y] points that never rises or dips beyond them (monotone cubic),
 * so the curve can't suggest air that is cleaner or dirtier than the forecast.
 */
export function smoothPath(points) {
  const n = points.length;
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const m = points.map((_, i) => {
    if (i === 0 || i === n - 1) return 0;
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  const f = (v) => Number(v.toFixed(2));
  return points.slice(1).reduce((d, [x, y], i) => {
    const [x0, y0] = points[i];
    const h = (x - x0) / 3;
    return `${d} C${f(x0 + h)},${f(y0 + m[i] * h)} ${f(x - h)},${f(y - m[i + 1] * h)} ${f(x)},${f(y)}`;
  }, `M${f(points[0][0])},${f(points[0][1])}`);
}

/** The stretch of blocks around the cleanest one that are nearly as clean: { start, end }. */
export function cleanestStretch(timeline) {
  const low = timeline.reduce((best, b, i) => (b.pm2_5 < timeline[best].pm2_5 ? i : best), 0);
  const near = (i) => timeline[i] && timeline[i].pm2_5 <= timeline[low].pm2_5 * 1.15;
  let [a, z] = [low, low];
  while (near(a - 1) && toMinutes(timeline[a - 1].end) === toMinutes(timeline[a].start)) a -= 1;
  while (near(z + 1) && toMinutes(timeline[z].end) === toMinutes(timeline[z + 1].start)) z += 1;
  return { start: timeline[a].start, end: timeline[z].end };
}

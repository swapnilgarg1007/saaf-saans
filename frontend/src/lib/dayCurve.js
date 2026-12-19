import { toMinutes } from "./time.js";

/** The stretch of blocks around the cleanest one that are nearly as clean: { start, end }. */
export function cleanestStretch(timeline) {
  const low = timeline.reduce((best, b, i) => (b.pm2_5 < timeline[best].pm2_5 ? i : best), 0);
  const near = (i) => timeline[i] && timeline[i].pm2_5 <= timeline[low].pm2_5 * 1.15;
  let [a, z] = [low, low];
  while (near(a - 1) && toMinutes(timeline[a - 1].end) === toMinutes(timeline[a].start)) a -= 1;
  while (near(z + 1) && toMinutes(timeline[z].end) === toMinutes(timeline[z + 1].start)) z += 1;
  return { start: timeline[a].start, end: timeline[z].end };
}

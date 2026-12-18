import saved from "../mock/plan-response.json";
import { formatTime, toMinutes } from "../lib/time.js";

// The hero: a real saved Delhi forecast drawn as a 24-hour smog curve, with Papa's
// walk sliding from the dirty morning into the clean afternoon. Taller means dirtier,
// the same as the results timeline.
const W = 1000;
const H = 230;
const TOP = 24;
const x = (minutes) => (minutes / 1440) * W;

function smoothPath(points) {
  // Catmull-Rom through the points, as cubic Béziers.
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
  }
  return d;
}

export default function SmogSky() {
  const blocks = saved.timeline;
  const walk = saved.plans.find((p) => p.status === "moved" && p.people.includes("Papa")) || saved.plans[0];
  const peak = Math.max(100, ...blocks.map((b) => b.pm2_5)) * 1.08;
  const y = (pm) => H - (pm / peak) * (H - TOP);

  const centres = blocks.map((b) => [x(toMinutes(b.start) + 90), y(b.pm2_5)]);
  const points = [[0, centres[0][1]], ...centres, [W, centres.at(-1)[1]]];
  const line = smoothPath(points);
  const area = `${line} L${W},${H} L0,${H} Z`;

  const from = { x: x(toMinutes(walk.original_start)), y: y(walk.original_avg_pm2_5) };
  const to = { x: x(toMinutes(walk.suggested_start)), y: y(walk.avg_pm2_5) };
  const lift = 46;
  const arc = `M${from.x + 14},${from.y - 14} C${from.x + 90},${Math.min(from.y, to.y) - lift - 40} ${to.x - 90},${Math.min(from.y, to.y) - lift} ${to.x - 4},${to.y - 18}`;
  const pct = (v, total) => `${(v / total) * 100}%`;
  const drop = Math.round((100 * (walk.original_avg_pm2_5 - walk.avg_pm2_5)) / walk.original_avg_pm2_5);

  return (
    <figure className="sky">
      <div
        className="sky-chart"
        role="img"
        aria-label={`Forecast for Delhi on 19 December: PM2.5 is about ${Math.round(walk.original_avg_pm2_5)} at ${formatTime(walk.original_start)} and about ${Math.round(walk.avg_pm2_5)} at ${formatTime(walk.suggested_start)}. Papa's walk moves to ${formatTime(walk.suggested_start)}.`}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="sky-air" x1="0" x2="1" y1="0" y2="0">
              {blocks.map((b) => (
                <stop key={b.start} offset={(toMinutes(b.start) + 90) / 1440} style={{ stopColor: `var(--${b.color})` }} />
              ))}
            </linearGradient>
            <linearGradient id="sky-fade" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity="0.9" />
              <stop offset="1" stopColor="#fff" stopOpacity="0.25" />
            </linearGradient>
            <mask id="sky-mask">
              <rect width={W} height={H} fill="url(#sky-fade)" />
            </mask>
            <filter id="sky-blur" x="-5%" y="-20%" width="110%" height="140%">
              <feGaussianBlur stdDeviation="9" />
            </filter>
          </defs>
          <path d={area} fill="url(#sky-air)" opacity="0.55" filter="url(#sky-blur)" />
          <path d={area} fill="url(#sky-air)" mask="url(#sky-mask)" />
          <path d={line} fill="none" stroke="var(--ink)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
          <path className="sky-arc" d={arc} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeDasharray="1" pathLength="1" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="sky-ghost" style={{ left: pct(from.x, W), top: pct(from.y, H) }} />
        <span className="sky-dot" style={{ left: pct(to.x, W), top: pct(to.y, H) }} />
        <span className="sky-label sky-label-from" style={{ left: pct(from.x, W), top: pct(from.y, H) }}>
          <b>Papa's walk, {formatTime(walk.original_start)}</b>
          PM2.5 {Math.round(walk.original_avg_pm2_5)}
        </span>
        <span className="sky-label sky-label-to" style={{ left: pct(to.x, W), top: pct(to.y, H) }}>
          <b>{formatTime(walk.suggested_start)}</b>
          PM2.5 {Math.round(walk.avg_pm2_5)}
        </span>
      </div>
      <div className="sky-ticks" aria-hidden="true">
        {[0, 6, 12, 18, 24].map((h) => (
          <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
            {formatTime(`${h}:00`)}
          </span>
        ))}
      </div>
      <figcaption>
        A real forecast for Delhi, 19 December. Cold, still air traps the smog near the ground until mid-morning. By 3 PM there
        is {drop}% less PM2.5 in the air Papa breathes.
      </figcaption>
    </figure>
  );
}

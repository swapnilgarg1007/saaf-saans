import { categoryRuns } from "../lib/summary.js";

// Shorter CPCB names for narrow phones, where the full names collide.
const SHORT = { Satisfactory: "Satisf.", Moderate: "Mod.", "Very Poor": "V. poor" };
import { formatTime, toMinutes } from "../lib/time.js";

const pct = (minutes) => `${(minutes / 1440) * 100}%`;
const PLACED = { kept: "kept", moved: "moved", mask: "wear an N95" };
const TICKS = [0, 3, 6, 9, 12, 15, 18, 21];

function Lane({ plan }) {
  const start = toMinutes(plan.suggested_start);
  const length = toMinutes(plan.suggested_end) - start;
  const original = plan.original_start ? toMinutes(plan.original_start) : null;
  const indoors = plan.status === "indoor_swap";
  const moved = plan.status === "moved" && original !== null && original !== start;
  const forward = original < start;
  const arrowFrom = forward ? original + length : start + length;
  const arrowTo = forward ? start : original;

  return (
    <li className="lane">
      <p className="lane-label">
        <b>{plan.activity}</b>{" "}
        {indoors ? (
          "do it indoors"
        ) : moved ? (
          <>
            <s>{formatTime(plan.original_start)}</s> to {formatTime(plan.suggested_start)}
          </>
        ) : (
          `${formatTime(plan.suggested_start)}, ${PLACED[plan.status]}`
        )}
      </p>
      <div className="lane-track" aria-hidden="true">
        {(moved || indoors) && original !== null && <span className="ghost" style={{ left: pct(original), width: pct(length) }} />}
        {moved && arrowTo > arrowFrom && (
          <span className={`arrow ${forward ? "" : "arrow-back"}`} style={{ left: pct(arrowFrom), width: pct(arrowTo - arrowFrom) }} />
        )}
        {!indoors && (
          <span
            className={`slot air-${plan.color} ${moved ? "slot-moved" : ""}`}
            style={{ left: pct(start), width: pct(length), "--from": pct(moved ? original : start) }}
          />
        )}
      </div>
    </li>
  );
}

export default function Timeline({ timeline, plans }) {
  const peak = Math.max(60, ...timeline.map((b) => b.pm2_5));
  const placed = plans.filter((p) => !p.error);

  return (
    <div className="timeline">
      <ol className="blocks">
        {timeline.map((b) => (
          <li key={b.start} className={`block air-${b.color}`} style={{ gridColumn: toMinutes(b.start) / 180 + 1 }}>
            <span className="sr-only">
              {formatTime(b.start)} to {formatTime(b.end)}: {b.category}, PM2.5
            </span>
            <span className="block-value">{Math.round(b.pm2_5)}</span>
            <span className="block-fill" style={{ "--share": b.pm2_5 / peak }} aria-hidden="true" />
          </li>
        ))}
      </ol>
      <div className="runs" aria-hidden="true">
        {categoryRuns(timeline).map((r) => (
          <span key={r.start} className={`run air-${r.color} ${r.span === 1 ? "run-short" : ""}`} style={{ gridColumn: `${toMinutes(r.start) / 180 + 1} / span ${r.span}` }}>
            <span className="run-full">{r.category}</span>
            <span className="run-abbr">{SHORT[r.category] || r.category}</span>
          </span>
        ))}
      </div>
      <div className="ticks" aria-hidden="true">
        {TICKS.map((h) => (
          <span key={h}>{formatTime(`${h}:00`)}</span>
        ))}
      </div>
      <ul className="lanes">
        {placed.map((p) => (
          <Lane key={p.id} plan={p} />
        ))}
      </ul>
      <p className="timeline-key">Taller means dirtier. Numbers are PM2.5 in µg/m³, averaged over 3 hours.</p>
    </div>
  );
}

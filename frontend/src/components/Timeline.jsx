import { useState } from "react";
import { cleanestStretch } from "../lib/dayCurve.js";
import { strictestLimit } from "../lib/limits.js";
import { t } from "../lib/i18n.js";
import { airRamp, css } from "../lib/pixels.js";
import { categoryRuns, smogAvoided } from "../lib/summary.js";
import { toMinutes } from "../lib/time.js";

const DAY = 1440;
const TICKS = [0, 3, 6, 9, 12, 15, 18, 21];
const pct = (minutes) => `${(minutes / DAY) * 100}%`;

function Lane({ plan, tx }) {
  const c = tx.chart;
  const start = toMinutes(plan.suggested_start);
  const length = toMinutes(plan.suggested_end) - start;
  const original = plan.original_start ? toMinutes(plan.original_start) : null;
  const indoors = plan.status === "indoor_swap";
  const moved = plan.status === "moved" && original !== null && original !== start;
  const later = original < start;
  const from = later ? original + length : start + length;
  const to = later ? start : original;
  const now = indoors
    ? c.indoors
    : `${c.time(plan.suggested_start)}${plan.status === "kept" ? c.kept : plan.status === "mask" ? c.mask : ""}`;
  // Time labels sit on the outer side of each end, so the arrow between them stays clear.
  const side = (minutes, outerRight) => (outerRight && minutes + length < DAY - 270 ? "right" : outerRight ? "left" : minutes > 230 ? "left" : "none");
  const oldSide = original === null ? "none" : side(original, !later);
  const newSide = moved ? side(start, later) : side(start, true);
  // Too close to midnight for a label outside: it goes inside, and the arrow stops short of it.
  const crowded = moved && (later ? newSide : oldSide) === "left";
  const tag = (minutes, where) => (where === "left" ? { right: `calc(${pct(DAY - minutes)} + 10px)` } : { left: `calc(${pct(minutes + length)} + 10px)` });

  return (
    <li className="lane">
      <p className="lane-name">
        <b>{tx.activity(plan.activity)}</b> <span>{plan.people.map(tx.person).join(", ")}</span>
        <span className="sr-only">
          : {moved ? c.moved(plan.original_start) : ""}
          {now}
        </span>
      </p>
      <div className="lane-track" aria-hidden="true">
        {(moved || indoors) && original !== null && (
          <>
            <span className="ghost" style={{ left: pct(original), width: pct(length) }} />
            {(indoors || oldSide !== "none") && (
              <s className="lane-time" style={tag(original, indoors ? "left" : oldSide)}>
                {c.time(plan.original_start)}
              </s>
            )}
          </>
        )}
        {moved && to > from && <span className={`arrow ${later ? "" : "arrow-back"}`} style={{ left: pct(from), width: `calc(${pct(to - from)} - ${crowded ? 68 : 0}px)` }} />}
        {indoors ? (
          <b className="lane-time" style={original === null ? { left: 0 } : tag(original, "right")}>
            {now}
          </b>
        ) : (
          <>
            <span
              className={`slot air-${plan.color} ${moved ? "slot-moved" : ""}`}
              style={{ left: pct(start), width: pct(length), "--from": pct(moved ? original : start) }}
            />
            <b className={`lane-time ${moved ? "lane-time-new" : ""}`} style={tag(start, newSide === "none" ? "right" : newSide)}>
              {now}
            </b>
          </>
        )}
      </div>
    </li>
  );
}

/** The day's smog as one shape, the strictest limit across it, and each plan moving under that line. */
export default function Timeline({ timeline, plans, request, ui = "en" }) {
  const tx = t(ui);
  const c = tx.chart;
  const avoided = smogAvoided(plans);
  const [hover, setHover] = useState(null); // index of the block under the pointer
  const strict = strictestLimit(request, plans);
  const top = Math.max(60, (strict?.limit || 0) * 1.08, ...timeline.map((b) => b.pm2_5));
  const y = (pm) => 100 - (pm / top) * 100;
  const mid = (b) => (toMinutes(b.start) + toMinutes(b.end)) / 2;
  const clean = cleanestStretch(timeline);
  const runs = categoryRuns(timeline);
  const point = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const minutes = ((e.clientX - box.left) / box.width) * DAY;
    const i = timeline.findIndex((b) => minutes >= toMinutes(b.start) && minutes < toMinutes(b.end));
    setHover(i < 0 ? null : i);
  };
  const over = hover === null ? null : timeline[hover];

  return (
    <section className="timeline" aria-labelledby="timeline-title">
      <div className="timeline-head">
        <h3 id="timeline-title">{c.title}</h3>
        <p>{c.cleanest(clean.start, clean.end)}</p>
      </div>

      <div className="clock">
        <div className="clock-back" aria-hidden="true">
          <span className="clock-clean" style={{ left: pct(toMinutes(clean.start)), width: pct(toMinutes(clean.end) - toMinutes(clean.start)) }} />
          {TICKS.slice(1).map((h) => (
            <i key={h} style={{ left: pct(h * 60) }} />
          ))}
        </div>

        <div className="clock-row">
          <div className="smog" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setHover(null)}>
            {timeline.map((b) => (
              <span key={b.start} className={`smog-block ${strict && b.pm2_5 <= strict.limit ? "smog-clean" : ""}`} aria-hidden="true"
                style={{ left: pct(toMinutes(b.start)), width: pct(toMinutes(b.end) - toMinutes(b.start)), top: `${y(b.pm2_5)}%`, "--b": css(airRamp(b.pm2_5)) }} />
            ))}
            {over && <span className="smog-cursor" style={{ left: pct(toMinutes(over.start)), width: pct(toMinutes(over.end) - toMinutes(over.start)) }} aria-hidden="true" />}
            {strict && (
              <div className="limit" style={{ top: `${y(strict.limit)}%` }} aria-hidden="true">
                <span>
                  {c.limit(strict.name)} <b>{strict.limit}</b>
                </span>
              </div>
            )}
            <ol>
              {timeline.map((b) => (
                <li key={b.start} className={`smog-value ${strict && b.pm2_5 < strict.limit && y(b.pm2_5) - y(strict.limit) < 22 ? "smog-value-under" : ""}`} style={{ left: pct(mid(b)), top: `${y(b.pm2_5)}%` }}>
                  <span className="sr-only">
                    {c.block(b.start, b.end, b.category)}
                  </span>
                  {Math.round(b.pm2_5)}
                </li>
              ))}
            </ol>
            {over && (
              <p className={`smog-tip ${hover > timeline.length / 2 ? "smog-tip-left" : ""}`} style={{ left: pct(hover > timeline.length / 2 ? toMinutes(over.start) : toMinutes(over.end)) }} aria-hidden="true">
                <b>{c.range(over.start, over.end)}</b>
                <span className={`dot air-${over.color}`} />
                {tx.category(over.category)}, {Math.round(over.pm2_5)} µg/m³
              </p>
            )}
          </div>
          {strict && <p className="sr-only">{`${c.limit(strict.name)}: ${strict.limit}.`}</p>}
          <div className="runs" aria-hidden="true">
            {runs.map((r) => (
              <span key={r.start} className={`run air-${r.color}`} style={{ gridColumn: `${toMinutes(r.start) / 180 + 1} / span ${r.span}` }}>
                <span className="run-full">{tx.category(r.category)}</span>
                <span className="run-abbr">{c.short(r.category)}</span>
              </span>
            ))}
          </div>
          <div className="ticks" aria-hidden="true">
            {TICKS.map((h) => (
              <span key={h}>{c.tick(h)}</span>
            ))}
          </div>
        </div>

        <ul className="lanes">
          {plans
            .filter((p) => !p.error)
            .map((p) => (
              <Lane key={p.id} plan={p} tx={tx} />
            ))}
        </ul>
      </div>
      <p className="timeline-key">
        {c.key} {avoided && c.exposure(avoided)}
      </p>
    </section>
  );
}

import { useEffect, useRef, useState } from "react";
import { cleanestStretch, smoothPath } from "../lib/dayCurve.js";
import { strictestLimit } from "../lib/limits.js";
import { t } from "../lib/i18n.js";
import { categoryRuns, changedTime } from "../lib/summary.js";
import { formatTime, toMinutes } from "../lib/time.js";

const DAY = 1440;
const TICKS = [0, 3, 6, 9, 12, 15, 18, 21];
const pct = (minutes) => `${(minutes / DAY) * 100}%`;

/** About how wide a label is, in px. Hindi vowel signs sit on the letter before them, so they don't count. */
const textWidth = (text) => text.replace(/\p{M}/gu, "").length * 8.6;

/** `track` is how wide the 24 hours are on this screen, in px. */
function Lane({ plan, tx, track }) {
  const start = toMinutes(plan.suggested_start);
  const length = toMinutes(plan.suggested_end) - start;
  const original = plan.original_start ? toMinutes(plan.original_start) : null;
  const indoors = plan.status === "indoor_swap";
  const moved = changedTime(plan);
  const later = original < start;
  const from = later ? original + length : start + length;
  const to = later ? start : original;
  const long = indoors
    ? tx.laneIndoors
    : plan.status === "kept" ? tx.laneKept(plan.suggested_start) : plan.status === "mask" ? tx.laneMask(plan.suggested_start) : tx.time(plan.suggested_start);
  const px = (minutes) => (minutes / DAY) * track;
  const old = original === null ? "" : tx.time(plan.original_start);
  const fitsRight = (minutes, text) => px(minutes + length) + 10 + textWidth(text) <= track + 10;
  const fitsLeft = (minutes, text) => px(minutes) - 10 >= textWidth(text);
  // On a narrow phone "1:30 PM, with an N95" can be too long for either side of a midday trip.
  const now = plan.status === "mask" && !fitsRight(start, long) && !fitsLeft(start, long) ? `${tx.time(plan.suggested_start)}, N95` : long;
  // Time labels sit on the outer side of each end, so the arrow between them stays clear.
  const side = (minutes, outerRight, text) => (outerRight && fitsRight(minutes, text) ? "right" : fitsLeft(minutes, text) ? "left" : outerRight ? "right" : "none");
  const newSide = moved ? side(start, later, now) : side(start, true, now);
  // An evening plan may have no room on its right. Then the old time goes beside the new one, on the left.
  const inwards = original !== null && (indoors ? !fitsRight(original, now) : moved && !later && !fitsRight(original, old));
  const both = inwards && fitsLeft(indoors ? original : start, `${old} ${now}`);
  const spot = (minutes, where, text) => (where === "left" ? [px(minutes) - 10 - textWidth(text), px(minutes) - 10] : [px(minutes + length) + 10, px(minutes + length) + 10 + textWidth(text)]);
  const collide = ([a, b], [c, d]) => a < d && c < b;
  // When the old time would land on the new one or its slot, it's left out: the card below has it too.
  const oldWants = original === null || inwards ? "none" : side(original, !later, old);
  const oldSpot = moved && oldWants !== "none" ? spot(original, oldWants, old) : null;
  const oldSide = oldSpot && (collide(oldSpot, spot(start, newSide, now)) || collide(oldSpot, [px(start) - 4, px(start + length) + 4])) ? "none" : oldWants;
  // Too close to midnight for a label outside: it goes inside, and the arrow stops short of it.
  const crowded = moved && later && newSide === "left";
  const tag = (minutes, where) => (where === "left" ? { right: `calc(${pct(DAY - minutes)} + 10px)` } : { left: `calc(${pct(minutes + length)} + 10px)` });

  return (
    <li className="lane">
      <p className="lane-name">
        <b>{plan.activity}</b> <span>{plan.people.join(", ")}</span>
        <span className="sr-only">
          : {moved ? tx.movedFrom(plan.original_start) : ""}
          {now}
        </span>
      </p>
      <div className="lane-track" aria-hidden="true">
        {(moved || indoors) && original !== null && (
          <>
            <span className="ghost" style={{ left: pct(original), width: pct(length) }} />
            {!inwards && (indoors ? fitsLeft(original, old) : oldSide !== "none") && (
              <s className="lane-time" style={tag(original, indoors ? "left" : oldSide)}>
                {tx.time(plan.original_start)}
              </s>
            )}
          </>
        )}
        {moved && to - from >= 60 && <span className={`arrow ${later ? "" : "arrow-back"}`} style={{ left: pct(from), width: `calc(${pct(to - from)} - ${crowded ? Math.round(textWidth(now)) + 14 : 0}px)` }} />}
        {indoors ? (
          <b className="lane-time" style={original === null ? { left: 0 } : tag(original, inwards ? "left" : "right")}>
            {both && <><s>{old}</s> </>}
            {now}
          </b>
        ) : (
          <>
            <span
              className={`slot air-${plan.color} ${moved ? "slot-moved" : ""}`}
              style={{ left: pct(start), width: pct(length), "--from": pct(moved ? original : start) }}
            />
            <b className={`lane-time ${moved ? "lane-time-new" : ""}`} style={tag(start, newSide === "none" ? "right" : newSide)}>
              {both && <><s>{old}</s> </>}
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
  const [hover, setHover] = useState(null); // index of the block under the pointer
  const day = useRef(null);
  const [track, setTrack] = useState(340);
  useEffect(() => {
    const measure = () => day.current && setTrack(day.current.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(day.current);
    return () => watch.disconnect();
  }, []);
  const strict = strictestLimit(request, plans);
  const top = Math.max(60, (strict?.limit || 0) * 1.08, ...timeline.map((b) => b.pm2_5));
  const y = (pm) => 100 - (pm / top) * 100;
  const mid = (b) => (toMinutes(b.start) + toMinutes(b.end)) / 2;
  const points = timeline.map((b) => [mid(b), y(b.pm2_5)]);
  const line = smoothPath([[toMinutes(timeline[0].start), points[0][1]], ...points, [toMinutes(timeline.at(-1).end), points.at(-1)[1]]]);
  const x0 = toMinutes(timeline[0].start);
  const x1 = toMinutes(timeline.at(-1).end);
  const clean = cleanestStretch(timeline);
  const runs = categoryRuns(timeline);
  // Each category keeps its own colour, with a short blend where one meets the next.
  const stops = runs.flatMap((r) => {
    const a = toMinutes(r.start);
    return [
      [Math.max(x0, a + (a > x0 ? 25 : 0)), r.color],
      [Math.min(x1, a + r.span * 180 - 25), r.color],
    ];
  });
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
        <h3 id="timeline-title">{tx.chartTitle}</h3>
        <p>
          {tx.cleanest(clean.start, clean.end)}
        </p>
      </div>

      <div className="clock">
        <div className="clock-back" aria-hidden="true">
          <span className="clock-clean" style={{ left: pct(toMinutes(clean.start)), width: pct(toMinutes(clean.end) - toMinutes(clean.start)) }} />
          {TICKS.slice(1).map((h) => (
            <i key={h} style={{ left: pct(h * 60) }} />
          ))}
        </div>

        <div className="clock-row">
          <div className="smog" ref={day} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setHover(null)}>
            <svg viewBox={`0 0 ${DAY} 100`} preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id="smog-air" gradientUnits="userSpaceOnUse" x1={x0} x2={x1} y1="0" y2="0">
                  {stops.map(([at, color], i) => (
                    <stop key={i} offset={(at - x0) / (x1 - x0)} style={{ stopColor: `var(--${color})` }} />
                  ))}
                </linearGradient>
                <linearGradient id="smog-fade" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor="#fff" stopOpacity="0.85" />
                  <stop offset="1" stopColor="#fff" stopOpacity="0.22" />
                </linearGradient>
                <mask id="smog-mask" maskUnits="userSpaceOnUse" x="0" y="0" width={DAY} height="100">
                  <rect width={DAY} height="100" fill="url(#smog-fade)" />
                </mask>
              </defs>
              <g mask="url(#smog-mask)">
                <path d={`${line} L${x1},100 L${x0},100 Z`} fill="url(#smog-air)" />
              </g>
              <path d={line} fill="none" stroke="url(#smog-air)" strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
            {over && <span className="smog-cursor" style={{ left: pct(toMinutes(over.start)), width: pct(toMinutes(over.end) - toMinutes(over.start)) }} aria-hidden="true" />}
            {strict && (
              <div className="limit" style={{ top: `${y(strict.limit)}%` }} aria-hidden="true">
                <span>
                  {tx.limitOf(strict.person, "")}<b>{strict.limit}</b>
                </span>
              </div>
            )}
            <ol>
              {timeline.map((b) => (
                <li key={b.start} className={`smog-value ${strict && b.pm2_5 < strict.limit && y(b.pm2_5) - y(strict.limit) < 22 ? "smog-value-under" : ""}`} style={{ left: pct(mid(b)), top: `${y(b.pm2_5)}%` }}>
                  <span className="sr-only">
                    {tx.span(b.start, b.end)}: {tx.category(b.category)}, PM2.5{" "}
                  </span>
                  {Math.round(b.pm2_5)}
                </li>
              ))}
            </ol>
            {over && (
              <p className={`smog-tip ${hover > timeline.length / 2 ? "smog-tip-left" : ""}`} style={{ left: pct(hover > timeline.length / 2 ? toMinutes(over.start) : toMinutes(over.end)) }} aria-hidden="true">
                <b>
                  {tx.span(over.start, over.end)}
                </b>
                <span className={`dot air-${over.color}`} />
                {tx.category(over.category)}, {Math.round(over.pm2_5)} µg/m³
              </p>
            )}
          </div>
          {strict && <p className="sr-only">{`${tx.limitOf(strict.person, strict.limit)}.`}</p>}
          <div className="runs" aria-hidden="true">
            {runs.map((r) => (
              <span key={r.start} className={`run air-${r.color}`} style={{ gridColumn: `${toMinutes(r.start) / 180 + 1} / span ${r.span}` }}>
                <span className="run-full">{tx.category(r.category)}</span>
                <span className="run-abbr">{tx.categoryShort(r.category)}</span>
              </span>
            ))}
          </div>
          <div className="ticks" aria-hidden="true">
            {TICKS.map((h) => (
              <span key={h}>{formatTime(`${h}:00`)}</span>
            ))}
          </div>
        </div>

        <ul className="lanes">
          {plans
            .filter((p) => !p.error)
            .map((p) => (
              <Lane key={p.id} plan={p} tx={tx} track={track} />
            ))}
        </ul>
      </div>
      <p className="timeline-key">{tx.chartKey}</p>
    </section>
  );
}

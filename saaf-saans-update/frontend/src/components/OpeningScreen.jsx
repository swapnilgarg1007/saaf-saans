import { useEffect, useRef } from "react";
import { airCategory, airColor } from "../lib/summary.js";
import { OPENING_HOURS, pmAt, WALK_FROM, WALK_TO } from "../lib/openingDay.js";
import { formatTime, toHHMM } from "../lib/time.js";
import { reducedMotion, usePlayhead } from "../lib/usePlayhead.js";
import { createScene } from "../scene/renderer.js";

/** A city whose smog is as thick as the forecast says at this minute. Purely a picture. */
function SmogScene({ minutes }) {
  const canvas = useRef(null);
  const scene = useRef(null);
  useEffect(() => {
    scene.current = createScene(canvas.current, { still: reducedMotion() });
    if (!scene.current) canvas.current.hidden = true; // no WebGL: the CSS gradient behind it stays
    return () => scene.current?.destroy();
  }, []);
  useEffect(() => {
    scene.current?.set(minutes, pmAt(minutes));
  }, [minutes]);
  return <canvas ref={canvas} className="scene" aria-hidden="true" />;
}

const LAST = 23 * 60;

/** The first screen: the city through one real winter day, and the box to describe your own. */
export default function OpeningScreen({ header, children }) {
  const { minutes, jump, glide } = usePlayhead(WALK_FROM);

  // One opening move: Papa's smoggy 7 AM clears into his new 3 PM.
  useEffect(() => {
    glide(WALK_TO, 4500, 1600);
  }, [glide]);

  const shown = Math.min(LAST, Math.round(minutes / 15) * 15);
  const pm = Math.round(pmAt(shown));
  const time = formatTime(toHHMM(shown));
  const color = airColor(pm);
  const near = (t) => Math.abs(shown - t) <= 30;

  return (
    <div className="opening-screen">
      <SmogScene minutes={minutes} />
      <div className="opening-inner">
        {header}
        <div className="opening-main">
          <div className="opening-left">
            <h2 className="opening-title">Your day, rescheduled around the smog.</h2>
            <p className="opening-lede">Saaf Saans moves your family's walks, sport and commutes to the cleanest hours of the day.</p>
            {children}
          </div>
          <div className="reading" aria-hidden="true">
            <p className="reading-time">{time}</p>
            <p className="reading-pm">{pm}</p>
            <p>
              <b className={`reading-tag air-${color}`}>{airCategory(pm)}</b> PM2.5
            </p>
            <p className="reading-walk">{near(WALK_FROM) ? "Papa's usual walk" : near(WALK_TO) ? "Papa's new time" : "\u00a0"}</p>
          </div>
        </div>
        <div className="ribbon">
          <div className="ribbon-track">
            {OPENING_HOURS.slice(0, 23).map((v, hour) => (
              <span key={hour} className={`air-${airColor(Math.round(v))}`} />
            ))}
            <i className="ribbon-knob" style={{ left: `${(Math.min(minutes, LAST) / LAST) * 100}%` }} />
            <input
              className="ribbon-slider"
              type="range"
              min="0"
              max={LAST}
              step="15"
              value={shown}
              aria-label="Time of day"
              aria-valuetext={`${time}, PM2.5 ${pm}, ${airCategory(pm)}`}
              onChange={(e) => jump(Number(e.target.value))}
            />
          </div>
          <p className="ribbon-note">
            <span>12 AM</span>
            <span>A real Delhi forecast, 19 December. Drag to see the air change.</span>
            <span>11 PM</span>
          </p>
        </div>
      </div>
    </div>
  );
}

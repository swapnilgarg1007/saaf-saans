import { useEffect, useRef, useState } from "react";
import { getStation } from "../api.js";
import { cleanestAhead, fetchHours, OPENING_HOURS, pmAt } from "../lib/openingDay.js";
import { airCategory, airColor } from "../lib/summary.js";
import { formatTime, istMinutesNow, toHHMM } from "../lib/time.js";
import { reducedMotion, usePlayhead } from "../lib/usePlayhead.js";
import { createScene } from "../scene/renderer.js";
import CityPicker from "./CityPicker.jsx";

const REFRESH_MS = 10 * 60 * 1000;

/** The chosen city, with smog as thick as the forecast says. Purely a picture. */
function SmogScene({ city, minutes, pm }) {
  const canvas = useRef(null);
  const scene = useRef(null);
  const drawn = useRef(city);
  useEffect(() => {
    scene.current = createScene(canvas.current, { still: reducedMotion(), city: drawn.current });
    if (!scene.current) canvas.current.hidden = true; // nothing can be drawn: the CSS gradient behind it stays
    return () => scene.current?.destroy();
  }, []);
  useEffect(() => {
    if (drawn.current !== city) scene.current?.setCity(city);
    drawn.current = city;
  }, [city]);
  useEffect(() => {
    scene.current?.set(minutes, pm);
  }, [minutes, pm]);
  return <canvas ref={canvas} className="scene" aria-hidden="true" />;
}

/** The forecast for this place: { hours, status: "loading" | "live" | "failed" | "saved" }. Refreshes while the page is open. */
function useForecast(location, replay) {
  const { lat, lon } = location;
  const [state, setState] = useState({ key: "", hours: null });
  const key = replay ? "replay" : `${lat},${lon}`;
  useEffect(() => {
    if (replay) return undefined;
    const control = new AbortController();
    let retry = null;
    let tries = 0;
    const load = () =>
      fetchHours({ lat, lon }, control.signal)
        .then((hours) => {
          tries = 0;
          setState({ key, hours });
        })
        .catch(() => {
          if (control.signal.aborted) return;
          setState((s) => (s.key === key && s.hours ? s : { key, hours: null }));
          // A blip shouldn't hide the forecast until the next refresh: try again soon, a few times.
          if (tries < 3) retry = setTimeout(load, 4000 * 2 ** tries++);
        });
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      control.abort();
      clearInterval(timer);
      clearTimeout(retry);
    };
  }, [key, lat, lon, replay]);
  if (replay) return { hours: OPENING_HOURS, status: "saved" };
  if (state.key !== key) return { hours: null, status: "loading" };
  return { hours: state.hours, status: state.hours ? "live" : "failed" }; // never another city's numbers
}

/** The nearest monitoring station's latest reading, so the model number sits next to a measured one. */
function useStation(location, replay) {
  const [station, setStation] = useState({ key: "", reading: null });
  const key = replay ? "" : `${location.lat},${location.lon}`;
  useEffect(() => {
    if (!key) return undefined;
    const control = new AbortController();
    getStation(location, control.signal).then((reading) => !control.signal.aborted && setStation({ key, reading }));
    return () => control.abort();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return station.key === key ? station.reading : null;
}

function useNow() {
  const [now, setNow] = useState(() => istMinutesNow());
  useEffect(() => {
    const timer = setInterval(() => setNow(istMinutesNow()), 30000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const AIR = { green: "var(--green)", amber: "var(--amber)", red: "var(--red)" };

/** The slider's track: each stretch coloured by its forecast, green when clean, red when bad. */
function trackColors(hours, now, span) {
  const stops = [];
  for (let m = 0; m <= span; m += 30) {
    const pm = pmAt(hours, now + m);
    if (pm != null) stops.push(`${AIR[airColor(pm)]} ${((m / span) * 100).toFixed(1)}%`);
  }
  return stops.length > 1 ? `linear-gradient(90deg, ${stops.join(", ")})` : "rgb(255 255 255 / 0.4)";
}

/** Labels under the slider: now, then every 6 hours on the clock. */
function ticks(now, span, replay) {
  const out = [{ at: 0, text: replay ? "7 AM" : "Now" }];
  const first = Math.ceil((now + 60) / 360) * 360; // the next 12 AM, 6 AM, 12 PM or 6 PM, at least an hour away
  for (let m = first; m - now <= span - 60; m += 360) out.push({ at: m - now, text: formatTime(toHHMM(m % 1440)) });
  return out;
}

/** The first screen: the air outside right now, and the box to describe your day. */
export default function OpeningScreen({ header, location, replay, onPick, children }) {
  const { hours, status } = useForecast(location, replay);
  const station = useStation(location, replay);
  const clock = useNow();
  // The saved demo day opens on the saved morning, so it looks the same every time.
  const now = replay ? 7 * 60 : clock;
  const best = hours && cleanestAhead(hours, now);

  // How far ahead of now the screen shows, in minutes. The slider and the "Cleanest ahead" button both move it.
  const { minutes: at, jump, glide } = usePlayhead(0);
  const place = `${location.lat},${location.lon},${replay}`;
  // True after "Cleanest ahead" is tapped, until the slider is moved by hand.
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    jump(0);
    setPinned(false);
  }, [place, jump]);

  const span = hours ? Math.max(0, Math.min(24 * 60, (hours.length - 1) * 60 - now)) : 0;
  const bestAhead = best ? best.minutes - now : null;
  // Away from now (by the button or the slider), the button brings you back.
  const showAhead = pinned || at >= 1;
  const minutes = now + at;
  const pm = hours ? pmAt(hours, minutes) : null;
  const shown = pm == null ? null : Math.round(pm);
  const dayMinutes = Math.round(minutes) % 1440;
  const nextDay = Math.floor(minutes / 1440) > Math.floor(now / 1440);
  const label =
    at < 1
      ? `${replay ? "" : "Now, "}${formatTime(toHHMM(now))}`
      : `${formatTime(toHHMM(Math.round(dayMinutes / 15) * 15 % 1440))}${nextDay ? " tomorrow" : ""}`;

  // How much cleaner that hour is than right now. A percentage says more than a bare PM2.5 number.
  const less = best ? Math.round(100 * (1 - best.pm / pmAt(hours, now))) : 0;

  const toggle = () => {
    setPinned(!showAhead);
    glide(showAhead ? 0 : bestAhead, showAhead ? 1200 : 2600);
  };

  return (
    <section className="opening-screen" aria-label="The air now, and your day">
      <SmogScene city={location.name} minutes={dayMinutes} pm={pm ?? 60} />
      <div className="opening-inner">
        {header}
        <div className="opening-main">
          <div className="opening-left">
            <h2 className="opening-title">Your day, rescheduled around the smog.</h2>
            <p className="opening-lede">Saaf Saans moves your family's walks, sport and commutes to the cleanest hours of the day.</p>
            {children}
          </div>
          <section className="reading" aria-label={`Air in ${location.name}`}>
            <CityPicker label="City" className="dropdown-sky" align="right" location={location} disabled={replay} onPick={onPick} />
            {shown == null ? (
              <p className="reading-wait" role="status">
                {status === "loading" ? "Reading the forecast…" : "The live forecast isn't available right now. You can still plan your day."}
              </p>
            ) : (
              <>
                <p className="reading-time">{label}</p>
                <p className="reading-pm">{shown}</p>
                <p className="reading-air">
                  <b className={`reading-tag air-${airColor(shown)}`}>{airCategory(shown)}</b> PM2.5
                </p>
                {station && at < 1 && (
                  <p className="reading-station">
                    <span>
                      Measured nearby, {formatTime(station.measured_local)}: <b>{station.pm2_5}</b>
                    </span>
                    {/* "Fort William, Kolkata - WBPCB" without the agency, which "Where the numbers come from" names */}
                    <span>
                      {station.name.replace(/\s+-\s+[^-]+$/, "")}, {station.distance_km} km away
                    </span>
                  </p>
                )}
              </>
            )}
            {hours &&
              (best || showAhead ? (
                <button type="button" className="reading-best" onClick={toggle}>
                  {showAhead
                    ? replay ? "Back to 7 AM" : "Back to now"
                    : (
                      <>
                        <i className={`reading-dot air-${airColor(best.pm)}`} aria-hidden="true" />
                        <span>
                          Cleanest at {formatTime(toHHMM(best.minutes % 1440))}
                          {best.tomorrow ? " tomorrow" : ""}, <b>{less}% less smog</b>
                        </span>
                      </>
                    )}
                </button>
              ) : (
                <p className="reading-none">Nothing much cleaner ahead</p>
              ))}
          </section>
        </div>
        {span > 0 && shown != null && (
          <div className="forecast-strip">
            <div className="forecast-strip-head">
              <span>Drag to see the air later</span>
              <b>
                {label}: {shown} <small>{airCategory(shown)}</small>
              </b>
            </div>
            <div className="forecast-strip-track">
              {best && bestAhead <= span && <i className={`strip-best air-${airColor(best.pm)}`} style={{ "--at": bestAhead / span }} aria-hidden="true" />}
              <input
                type="range"
                min={0}
                max={span}
                step={15}
                value={Math.round(at / 15) * 15}
                onChange={(e) => {
                  setPinned(false);
                  jump(Number(e.target.value));
                }}
                aria-label="See the forecast later"
                aria-valuetext={`${label}: PM2.5 ${shown}, ${airCategory(shown)}`}
                style={{ "--track": trackColors(hours, now, span) }}
              />
            </div>
            <div className="forecast-strip-ticks" aria-hidden="true">
              {ticks(now, span, replay).map((t) => (
                <span key={t.at} style={{ left: `${(t.at / span) * 100}%` }}>
                  {t.text}
                </span>
              ))}
            </div>
          </div>
        )}
        <p className="opening-source">
          {status === "live" &&
            (station
              ? "Big number: CAMS forecast for this hour. Measured nearby: a government monitor, through OpenAQ."
              : "Live CAMS forecast for this hour, not a street sensor.")}
          {replay && "Saved Delhi forecast for 19 December."}
        </p>
      </div>
    </section>
  );
}

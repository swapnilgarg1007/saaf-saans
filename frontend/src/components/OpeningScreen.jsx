import { useEffect, useRef, useState } from "react";
import { CITIES } from "../lib/cities.js";
import { findLocation } from "../lib/findLocation.js";
import { cleanestAhead, fetchHours, OPENING_HOURS, pmAt } from "../lib/openingDay.js";
import { airCategory, airColor } from "../lib/summary.js";
import { formatTime, istMinutesNow, toHHMM } from "../lib/time.js";
import { reducedMotion, usePlayhead } from "../lib/usePlayhead.js";
import { createScene } from "../scene/renderer.js";
import { PinIcon } from "./icons.jsx";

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
    const load = () =>
      fetchHours({ lat, lon }, control.signal)
        .then((hours) => setState({ key, hours }))
        .catch(() => !control.signal.aborted && setState((s) => (s.key === key && s.hours ? s : { key, hours: null })));
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      control.abort();
      clearInterval(timer);
    };
  }, [key, lat, lon, replay]);
  if (replay) return { hours: OPENING_HOURS, status: "saved" };
  if (state.key !== key) return { hours: null, status: "loading" };
  return { hours: state.hours, status: state.hours ? "live" : "failed" }; // never another city's numbers
}

function useNow() {
  const [now, setNow] = useState(() => istMinutesNow());
  useEffect(() => {
    const timer = setInterval(() => setNow(istMinutesNow()), 30000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function PlacePicker({ location, replay, onPick }) {
  const [state, setState] = useState({ busy: false, error: "" });
  const choose = async (value) => {
    setState({ busy: false, error: "" });
    if (value !== "locate") return onPick(CITIES.find((c) => c.name === value) || location);
    setState({ busy: true, error: "" });
    try {
      onPick(await findLocation());
      setState({ busy: false, error: "" });
    } catch (e) {
      setState({ busy: false, error: e.message });
    }
  };
  const known = CITIES.some((c) => c.name === location.name);
  return (
    <div className="place">
      <label className="place-picker">
        <PinIcon />
        <span className="sr-only">City</span>
        <select value={location.name} disabled={replay || state.busy} onChange={(e) => choose(e.target.value)}>
          {!known && <option value={location.name}>{location.name}</option>}
          {CITIES.map((c) => (
            <option key={c.name}>{c.name}</option>
          ))}
          <option value="locate">Use my location</option>
        </select>
      </label>
      {state.busy && <p role="status">Finding you…</p>}
      {state.error && (
        <p className="place-error" role="alert">
          {state.error}
        </p>
      )}
    </div>
  );
}

/** The first screen: the air outside right now, and the box to describe your day. */
export default function OpeningScreen({ header, location, replay, onPick, children }) {
  const { hours, status } = useForecast(location, replay);
  const clock = useNow();
  // Demo replay opens on the saved morning, so it looks the same every time.
  const now = replay ? 7 * 60 : clock;
  const best = hours && cleanestAhead(hours, now);

  // 0 is now, 1 is the cleanest hour ahead.
  const { minutes: at, jump, glide } = usePlayhead(0);
  const [ahead, setAhead] = useState(false);
  const place = `${location.lat},${location.lon},${replay}`;
  useEffect(() => {
    jump(0);
    setAhead(false);
  }, [place, jump]);

  const showAhead = ahead && Boolean(best);
  const minutes = best ? now + (best.minutes - now) * at : now;
  const pm = hours ? pmAt(hours, minutes) : null;
  const shown = pm == null ? null : Math.round(pm);
  const dayMinutes = Math.round(minutes) % 1440;
  const label = at === 0 ? `${replay ? "" : "Now, "}${formatTime(toHHMM(now))}` : formatTime(toHHMM(Math.round(dayMinutes / 15) * 15));

  const toggle = () => {
    setAhead(!showAhead);
    glide(showAhead ? 0 : 1, 2600);
  };

  return (
    <div className="opening-screen">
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
            <PlacePicker location={location} replay={replay} onPick={onPick} />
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
              </>
            )}
            {hours &&
              (best ? (
                <button type="button" className="reading-best" onClick={toggle}>
                  {showAhead
                    ? replay ? "Back to 7 AM" : "Back to now"
                    : `Cleanest ahead: ${formatTime(toHHMM(best.minutes % 1440))}${best.tomorrow ? " tomorrow" : ""}, ${Math.round(best.pm)}`}
                </button>
              ) : (
                <p className="reading-none">No cleaner hour in the next day</p>
              ))}
          </section>
        </div>
        <p className="opening-source">
          {status === "live" && "Live CAMS forecast for this hour, not a street sensor."}
          {replay && "Demo replay: a saved Delhi forecast for 19 December."}
        </p>
      </div>
    </div>
  );
}

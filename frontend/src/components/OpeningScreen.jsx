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

/** The first screen: the air outside right now, and the box to describe your day. */
export default function OpeningScreen({ header, location, replay, onPick, children }) {
  const { hours, status } = useForecast(location, replay);
  const station = useStation(location, replay);
  const clock = useNow();
  // The saved demo day opens on the saved morning, so it looks the same every time.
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
                {station && at === 0 && (
                  <p className="reading-station">
                    Measured nearby: <b>{station.pm2_5}</b> at {station.name}
                    {station.provider && !station.name.includes(station.provider) ? ` (${station.provider})` : ""}, {station.distance_km} km
                    away, {formatTime(station.measured_local)}
                  </p>
                )}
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
          {status === "live" &&
            (station
              ? "Big number: CAMS forecast for this hour. Measured nearby: a government monitor, through OpenAQ."
              : "Live CAMS forecast for this hour, not a street sensor.")}
          {replay && "Saved Delhi forecast for 19 December."}
        </p>
      </div>
    </div>
  );
}

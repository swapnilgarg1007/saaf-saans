import { useEffect, useRef, useState } from "react";
import { getStation } from "../api.js";
import { fetchHours, OPENING_HOURS } from "../lib/openingDay.js";
import { formatTime, istMinutesNow } from "../lib/time.js";
import AirWidget from "./AirWidget.jsx";
import CityPicker from "./CityPicker.jsx";
import LiveText from "./LiveText.jsx";
import Sky from "./Sky.jsx";

const REFRESH_MS = 10 * 60 * 1000;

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

/** The first screen: the box to describe your day, and the best time to go out. */
export default function OpeningScreen({ header, location, replay, onPick, children }) {
  const { hours, status } = useForecast(location, replay);
  const station = useStation(location, replay);
  const clock = useNow();
  // The saved demo day starts at midnight and opens at 7 AM. A live day starts at this hour.
  const now = replay ? 7 * 60 : clock;
  const from = replay ? 0 : Math.floor(clock / 60) * 60;

  const air = useRef({ minute: now, pm: 60 }); // the widget moves this, and the sky follows it

  return (
    <div className="opening-screen">
      <Sky air={air} />
      <div className="opening-inner">
        {header}
        <div className="opening-main">
          <div className="opening-left">
            <h2 className="opening-title">
              <LiveText>Your day, rescheduled around the smog.</LiveText>
            </h2>
            {children}
          </div>
          <section className="reading" aria-label={`Air in ${location.name}`}>
            <CityPicker label="City" align="right" location={location} disabled={replay} onPick={onPick} />
            {hours ? (
              <AirWidget hours={hours} from={from} now={now} air={air} />
            ) : (
              <p className="reading-wait" role="status">
                {status === "loading" ? "Reading the forecast…" : "The live forecast isn't available right now. You can still plan your day."}
              </p>
            )}
            <p className="opening-source">
              {station && (
                <>
                  Measured nearby: <b>{station.pm2_5}</b> at {station.name}
                  {station.provider && !station.name.includes(station.provider) ? ` (${station.provider})` : ""}, {station.distance_km} km away, {formatTime(station.measured_local)}.{" "}
                </>
              )}
              {status === "live" && "CAMS forecast, not a street sensor."}
              {replay && "Saved Delhi forecast for 19 December."}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

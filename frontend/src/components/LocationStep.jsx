import { useState } from "react";
import { CITIES, isInIndia } from "../lib/cities.js";
import { formatDate, istDate } from "../lib/time.js";

const GEO_ERRORS = {
  1: "Location permission is off. Allow it in your browser, or pick a city.",
  2: "Your device couldn't find its location. Pick a city instead.",
  3: "Finding your location took too long. Pick a city instead.",
};

export default function LocationStep({ form, update }) {
  const [query, setQuery] = useState("");
  const [geo, setGeo] = useState({ busy: false, error: "" });

  if (form.replay) {
    return (
      <section className="step" aria-labelledby="step-where">
        <h2 id="step-where">Where and when</h2>
        <p className="note">
          Demo replay is on. It uses a real Delhi forecast saved on 18 December 2026, for Saturday 19 December. Turn it off to
          choose a place and day.
        </p>
      </section>
    );
  }

  const matches = CITIES.filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()));
  const pick = (location) => {
    update({ location });
    setQuery("");
    setGeo({ busy: false, error: "" });
  };

  const locate = () => {
    if (!navigator.geolocation) return setGeo({ busy: false, error: GEO_ERRORS[2] });
    setGeo({ busy: true, error: "" });
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        // Two decimals is about 1 km. The forecast grid is 45 km, so nothing finer is needed.
        const lat = Number(coords.latitude.toFixed(2));
        const lon = Number(coords.longitude.toFixed(2));
        if (!isInIndia(lat, lon)) return setGeo({ busy: false, error: "Saaf Saans only covers India for now. Pick a city." });
        pick({ name: "Your location", lat, lon });
      },
      (e) => setGeo({ busy: false, error: GEO_ERRORS[e.code] || GEO_ERRORS[2] }),
      { timeout: 10000, maximumAge: 600000 }
    );
  };

  const days = [0, 1, 2].map((d) => istDate(d));
  const dayNames = ["Today", "Tomorrow", formatDate(days[2], { weekday: "long" })];

  return (
    <section className="step" aria-labelledby="step-where">
      <h2 id="step-where">Where and when</h2>
      <div className="field">
        <label htmlFor="city">Search city</label>
        <div className="row">
          <input
            id="city"
            type="search"
            autoComplete="off"
            placeholder="Delhi, Patna, Lucknow"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (matches.length && query.trim()) pick(matches[0]);
              }
            }}
          />
          <button type="button" className="button-quiet" onClick={locate} disabled={geo.busy}>
            {geo.busy ? "Locating…" : "Use my location"}
          </button>
        </div>
      </div>
      <div className="chips" role="group" aria-label="City">
        {form.location.name === "Your location" && (
          <button type="button" className="chip" aria-pressed="true">
            Your location
          </button>
        )}
        {matches.map((c) => (
          <button type="button" className="chip" key={c.name} aria-pressed={form.location.name === c.name} onClick={() => pick(c)}>
            {c.name}
          </button>
        ))}
        {!matches.length && <p className="note">No match. Pick one of the listed cities, or use your location.</p>}
      </div>
      {geo.error && (
        <p className="error" role="alert">
          {geo.error}
        </p>
      )}
      <fieldset className="days">
        <legend>Day</legend>
        {days.map((iso, i) => (
          <label key={iso} className="day">
            <input type="radio" name="day" value={iso} checked={form.date === iso} onChange={() => update({ date: iso })} />
            <span>
              <b>{dayNames[i]}</b>
              {formatDate(iso, { day: "numeric", month: "short" })}
            </span>
          </label>
        ))}
      </fieldset>
    </section>
  );
}

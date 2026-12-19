import { useState } from "react";
import { CITIES } from "../lib/cities.js";
import { findLocation } from "../lib/findLocation.js";
import { formatDate, istDate } from "../lib/time.js";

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

  const locate = async () => {
    setGeo({ busy: true, error: "" });
    try {
      pick(await findLocation());
    } catch (e) {
      setGeo({ busy: false, error: e.message });
    }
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

import { formatDate, istDate } from "../lib/time.js";
import { useStation } from "../lib/useStation.js";
import CityPicker from "./CityPicker.jsx";
import DataSource from "./DataSource.jsx";

export default function LocationStep({ form, update }) {
  const station = useStation(form.location, form.replay);
  if (form.replay) {
    return (
      <section className="step step-where" aria-labelledby="step-where">
        <h2 id="step-where">Where and when</h2>
        <p className="note">This is a saved demo day: a real Delhi forecast from 18 December 2026, for Saturday 19 December.</p>
      </section>
    );
  }

  const days = [0, 1, 2].map((d) => istDate(d));
  const dayNames = ["Today", "Tomorrow", formatDate(days[2], { weekday: "long" })];

  return (
    <section className="step step-where" aria-labelledby="step-where">
      <h2 id="step-where">Where and when</h2>
      <div className="field">
        <label htmlFor="city">Place</label>
        <CityPicker id="city" location={form.location} onPick={(location) => update({ location })} />
      </div>
      <DataSource location={form.location} station={station} />
      <fieldset className="days">
        <legend>Day</legend>
        <div className="days-row">
          {days.map((iso, i) => (
            <label key={iso} className="day">
              <input type="radio" name="day" value={iso} checked={form.date === iso} onChange={() => update({ date: iso })} />
              <span>
                <b>{dayNames[i]}</b> {formatDate(iso, { day: "numeric", month: "short" })}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  );
}

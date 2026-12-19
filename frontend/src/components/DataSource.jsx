import { IS_MOCK } from "../api.js";
import { formatTime } from "../lib/time.js";
import { stationNote } from "../lib/station.js";

const mapLink = (lat, lon) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=13/${lat}/${lon}`;
const fmt = (n) => Number(n).toFixed(3);

/**
 * Where the numbers come from: the spot we used, the forecast model, and the government monitor
 * the forecast is checked against. station: a reading, null for none, undefined while loading.
 * In results, `checked` is the station info the plan actually used.
 */
export default function DataSource({ location, station, checked = false, replay = false }) {
  if (!location) return null;
  const who = station && (station.provider && !station.name.includes(station.provider) ? `${station.name} (${station.provider})` : station.name);
  let ground;
  if (replay) ground = <p>This saved demo day uses the forecast alone, as it was saved.</p>;
  else if (IS_MOCK) ground = <p>With the live app, the nearest government monitor (from OpenAQ) shows here.</p>;
  else if (station === undefined) ground = <p>Looking for the nearest government monitor…</p>;
  else if (!station)
    ground = <p>No government monitor within 25 km has reported in the last 3 hours, so the forecast is used on its own.</p>;
  else
    ground = (
      <>
        <p>
          <b>{who}</b>, {station.distance_km} km from you
          {station.lat != null && (
            <>
              {" · "}
              <a href={mapLink(station.lat, station.lon)} target="_blank" rel="noopener noreferrer">
                map
              </a>
            </>
          )}
        </p>
        <p>
          Measured PM2.5 <b>{station.pm2_5} µg/m³</b>
          {station.measured_local ? ` at ${formatTime(station.measured_local)}` : ""}.
        </p>
        {checked && station.model_pm2_5 != null && <p className="note">{stationNote(station)}</p>}
        {station.distance_km > 10 && (
          <p className="note">This monitor is over 10 km away, so your street may differ. Type a nearer area for a closer one.</p>
        )}
      </>
    );

  return (
    <section className="data-source" aria-label="Where the air numbers come from">
      <h3>Where the numbers come from</h3>
      <dl>
        <div>
          <dt>Your spot</dt>
          <dd>
            <p>
              <b>{location.name}</b> · {fmt(location.lat)}, {fmt(location.lon)} ·{" "}
              <a href={mapLink(location.lat, location.lon)} target="_blank" rel="noopener noreferrer">
                map
              </a>
            </p>
          </dd>
        </div>
        <div>
          <dt>Forecast</dt>
          <dd>
            <p>CAMS air-quality model (Copernicus, via Open-Meteo). It covers squares about 45 km wide, so it gives the air for your wider area.</p>
          </dd>
        </div>
        <div>
          <dt>Checked against</dt>
          <dd>{ground}</dd>
        </div>
      </dl>
    </section>
  );
}

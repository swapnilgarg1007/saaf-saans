import { IS_MOCK } from "../api.js";
import { formatTime } from "../lib/time.js";
import { stationNote } from "../lib/station.js";
import { ChevronIcon } from "./icons.jsx";

const HI = {
  title: "ये अंक कहाँ से आए", spot: "आपकी जगह", forecast: "पूर्वानुमान", checked: "किससे मिलाया", map: "नक्शा",
  model: "CAMS वायु गुणवत्ता मॉडल (Copernicus, Open-Meteo से)। इसका हर खाना लगभग 45 किमी चौड़ा है, इसलिए यह आपके पूरे इलाके की हवा बताता है।",
  replay: "इस डेमो दिन में सिर्फ़ सहेजा हुआ पूर्वानुमान इस्तेमाल हुआ है।",
  none: "25 किमी के अंदर किसी सरकारी मॉनिटर की ताज़ा रीडिंग नहीं मिली, इसलिए सिर्फ़ पूर्वानुमान इस्तेमाल हुआ है।",
};
const EN = { title: "Where the numbers come from", spot: "Your spot", forecast: "Forecast", checked: "Checked against", map: "map",
  model: "CAMS air-quality model (Copernicus, via Open-Meteo). It covers squares about 45 km wide, so it gives the air for your wider area.",
  replay: "This saved demo day uses the forecast alone, as it was saved.",
  none: "There was no recent reading to use from a government monitor within 25 km, so the forecast is used on its own.",
};

const mapLink = (lat, lon) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=13/${lat}/${lon}`;
const fmt = (n) => Number(n).toFixed(3);

/**
 * Where the numbers come from: the spot we used, the forecast model, and the government monitor
 * the forecast is checked against. station: a reading, null for none, undefined while loading.
 * In results, `checked` is the station info the plan actually used.
 */
export default function DataSource({ location, station, checked = false, replay = false, ui = "en" }) {
  if (!location) return null;
  const tx = ui === "hi" ? HI : EN;
  const who = station && (station.provider && !station.name.includes(station.provider) ? `${station.name} (${station.provider})` : station.name);
  let ground;
  if (replay) ground = <p>{tx.replay}</p>;
  else if (IS_MOCK) ground = <p>With the live app, the nearest government monitor (from OpenAQ) shows here.</p>;
  else if (station === undefined) ground = <p>Looking for the nearest government monitor…</p>;
  else if (!station)
    ground = <p>{tx.none}</p>;
  else
    ground = (
      <>
        <p>
          <b>{who}</b>, {station.distance_km} km from you
          {station.lat != null && (
            <>
              {" · "}
              <a href={mapLink(station.lat, station.lon)} target="_blank" rel="noopener noreferrer">
                {tx.map}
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
    <details className="data-source">
      <summary>
        {tx.title} <ChevronIcon />
      </summary>
      <dl>
        <div>
          <dt>{tx.spot}</dt>
          <dd>
            <p>
              <b>{location.name}</b> · {fmt(location.lat)}, {fmt(location.lon)} ·{" "}
              <a href={mapLink(location.lat, location.lon)} target="_blank" rel="noopener noreferrer">
                {tx.map}
              </a>
            </p>
          </dd>
        </div>
        <div>
          <dt>{tx.forecast}</dt>
          <dd>
            <p>{tx.model}</p>
          </dd>
        </div>
        <div>
          <dt>{tx.checked}</dt>
          <dd>{ground}</dd>
        </div>
      </dl>
    </details>
  );
}

import { formatTime } from "./time.js";

/** One line on the nearby monitoring station the forecast was checked against, if any. */
export function stationNote(station) {
  if (!station) return "";
  const who = station.provider && !station.name.includes(station.provider) ? `${station.name} (${station.provider})` : station.name;
  const reading = `${station.pm2_5} µg/m³ at ${formatTime(station.measured_local)}, when the model said ${station.model_pm2_5}`;
  // A station can raise the forecast, never lower it.
  if (!(station.ratio > 1)) return `Checked against the monitoring station ${who}, ${station.distance_km} km away: ${reading}. We keep the higher forecast, to be safe.`;
  return station.applies_to_plan_day
    ? `Checked against the monitoring station ${who}, ${station.distance_km} km away: ${reading}. The next few hours are adjusted to match.`
    : `Checked against the monitoring station ${who}, ${station.distance_km} km away: ${reading}. A reading from today only nudges tomorrow's forecast slightly.`;
}

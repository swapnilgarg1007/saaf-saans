import { istDate } from "./time.js";

// Hourly PM2.5 for Delhi on 19 December 2026, from the saved forecast the backend replays
// (backend/src/fixtures). Used for the saved demo day (?demo).
// tests/lib.test.js checks the two match.
export const OPENING_DATE = "2026-12-19";
export const OPENING_HOURS = [96.6, 91.3, 86.8, 83.4, 80.6, 79.4, 82.2, 90.8, 93.1, 88.0, 78.7, 67.8, 56.7, 47.8, 42.8, 40.7, 46.2, 62.6, 74.0, 78.5, 81.5, 84.1, 86.1, 85.2];

const API = "https://air-quality-api.open-meteo.com/v1/air-quality";

/** Today and tomorrow, hour by hour, for one place: 48 numbers (or null), starting at midnight India time. */
export async function fetchHours({ lat, lon }, signal) {
  // A day either side, so the hours still line up just after midnight, whichever day the API starts on.
  const query = new URLSearchParams({ latitude: lat, longitude: lon, hourly: "pm2_5", timezone: "Asia/Kolkata", past_days: 1, forecast_days: 3 });
  const response = await fetch(`${API}?${query}`, { signal });
  if (!response.ok) throw new Error(`Forecast ${response.status}`);
  const { hourly } = await response.json();
  const start = (hourly?.time || []).indexOf(`${istDate(0)}T00:00`);
  if (start < 0) throw new Error("Forecast is for another day");
  const hours = hourly.pm2_5.slice(start, start + 48);
  if (!hours.some((v) => v != null)) throw new Error("Forecast is empty");
  return hours;
}

/** PM2.5 at any minute since the first midnight, blended between hours. Null if there's no forecast. */
export function pmAt(hours, minutes) {
  const at = Math.min(Math.max(minutes / 60, 0), hours.length - 1);
  const i = Math.floor(at);
  const a = hours[i];
  const b = hours[Math.min(i + 1, hours.length - 1)] ?? a;
  return a == null ? null : a + (b - a) * (at - i);
}

/** The cleanest daytime hour (6 AM to 8 PM) in the next 24, or null when no hour is at least 5% cleaner than now. */
export function cleanestAhead(hours, nowMinutes) {
  const now = pmAt(hours, nowMinutes);
  let best = null;
  const first = Math.floor(nowMinutes / 60) + 1;
  for (let i = first; i < Math.min(hours.length, first + 24); i++) {
    if (hours[i] == null || i % 24 < 6 || i % 24 > 20) continue;
    if (!best || hours[i] < best.pm) best = { minutes: i * 60, pm: hours[i], tomorrow: i >= 24 };
  }
  return best && best.pm < now * 0.95 ? best : null;
}


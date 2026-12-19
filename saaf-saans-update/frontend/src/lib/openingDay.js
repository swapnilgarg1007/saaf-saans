import { toMinutes } from "./time.js";

// Hourly PM2.5 for Delhi on 19 December 2026, from the saved forecast the backend replays
// (backend/src/fixtures). tests/lib.test.js checks the two match.
export const OPENING_DATE = "2026-12-19";
export const OPENING_HOURS = [96.6, 91.3, 86.8, 83.4, 80.6, 79.4, 82.2, 90.8, 93.1, 88.0, 78.7, 67.8, 56.7, 47.8, 42.8, 40.7, 46.2, 62.6, 74.0, 78.5, 81.5, 84.1, 86.1, 85.2];

/** PM2.5 at any minute, blended between hours so the scene changes smoothly. */
export function pmAt(minutes) {
  const at = Math.min(Math.max(minutes / 60, 0), 23);
  const i = Math.floor(at);
  const next = OPENING_HOURS[Math.min(i + 1, 23)];
  return OPENING_HOURS[i] + (next - OPENING_HOURS[i]) * (at - i);
}

export const WALK_FROM = toMinutes("07:00");
export const WALK_TO = toMinutes("15:00");

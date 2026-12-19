import { formatTime, toHHMM } from "./time.js";

/** 90 -> "1 h 30 min" */
export function formatDuration(minutes) {
  const total = Number(minutes) || 0;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(" ");
}

const DURATIONS = [10, 15, 20, 30, 40, 45, 50, 60, 75, 90, 105, 120, 150, 180, 240, 300, 360, 480];

/** Common lengths, plus this plan's own length if it's a different one. */
export function durationOptions(current) {
  const own = Number(current);
  const all = own && !DURATIONS.includes(own) ? [...DURATIONS, own].sort((a, b) => a - b) : DURATIONS;
  return all.map((m) => ({ value: m, label: formatDuration(m) }));
}

/** Every quarter hour, plus this plan's own time if it falls in between. */
export function timeOptions(current) {
  const times = Array.from({ length: 96 }, (_, i) => toHHMM(i * 15));
  if (current && !times.includes(current)) times.push(current);
  return times.sort().map((t) => ({ value: t, label: formatTime(t) }));
}

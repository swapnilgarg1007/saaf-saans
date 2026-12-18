const IST = "Asia/Kolkata";

export function toMinutes(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function toHHMM(minutes) {
  const h = Math.floor(minutes / 60);
  return `${String(h).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** "15:00" -> "3 PM", "06:30" -> "6:30 AM", "24:00" -> "12 AM" */
export function formatTime(hhmm) {
  const total = toMinutes(hhmm) % 1440;
  const h = Math.floor(total / 60);
  const m = total % 60;
  const minutes = m ? `:${String(m).padStart(2, "0")}` : "";
  return `${h % 12 || 12}${minutes} ${h < 12 ? "AM" : "PM"}`;
}

/** The backend writes 24-hour times inside reasons. Show them like the rest of the app. */
export function friendlyTimes(text) {
  return text.replace(/\b([01]?\d|2[0-4]):([0-5]\d)\b(\s*[AaPp]\.?[Mm]\b\.?)?/g, (all, h, m, suffix) =>
    // The non-breaking space keeps "3 PM" on one line.
    suffix ? all : formatTime(`${h}:${m}`).replace(" ", "\u00a0")
  );
}

/** Today's date in India as YYYY-MM-DD, plus `offset` days. */
export function istDate(offset = 0, now = new Date()) {
  const shifted = new Date(now.getTime() + offset * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(shifted);
}

export function istMinutesNow(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: IST, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return get("hour") * 60 + get("minute");
}

/** "2026-12-19" -> "Saturday, 19 December" */
export function formatDate(iso, options = { weekday: "long", day: "numeric", month: "long" }) {
  return new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

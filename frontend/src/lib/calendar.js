/** One plan as an .ics calendar event, so a moved walk turns into a reminder on the phone. */
const pad = (n) => String(n).padStart(2, "0");

function stamp(date, hhmm) {
  // Local Indian time, written as floating local time so the phone shows it as typed.
  const [h, m] = hhmm.split(":").map(Number);
  const extra = Math.floor(h / 24);
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + extra);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(h % 24)}${pad(m)}00`;
}

const escape = (s) => String(s).replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");

export function planToIcs(plan, date, place = "") {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Saaf Saans//Plan//EN",
    "BEGIN:VEVENT",
    `UID:${plan.id}-${date}@saafsaans`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART:${stamp(date, plan.suggested_start)}`,
    `DTEND:${stamp(date, plan.suggested_end)}`,
    `SUMMARY:${escape(`${plan.activity} (${plan.people.join(", ")})`)}`,
    `DESCRIPTION:${escape(`${plan.reason} From Saaf Saans: guidance from a model forecast, not medical advice.`)}`,
    place ? `LOCATION:${escape(place)}` : null,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escape(plan.activity)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);
  return lines.join("\r\n");
}

export function calendarHref(plan, date, place) {
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(planToIcs(plan, date, place))}`;
}

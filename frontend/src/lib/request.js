import { istDate, istMinutesNow, formatTime, toHHMM, toMinutes } from "./time.js";

// Replay always uses this one saved forecast, so the place and date are fixed.
export const REPLAY = { location: { name: "Delhi", lat: 28.61, lon: 77.21 }, date: "2026-12-19" };
export const MAX_ITEMS = 10;

/** Next free id, like p3 or a2. */
export function nextId(prefix, items) {
  const used = items.map((i) => Number(i.id.slice(prefix.length)) || 0);
  return `${prefix}${Math.max(0, ...used) + 1}`;
}

/** Returns { field key: message }. Empty means the form is ready to send. */
export function validate(form, now = new Date()) {
  const errors = {};
  if (!form.people.length) errors.people = "Add at least one person.";
  if (!form.plans.length) errors.plans = "Add at least one outdoor plan.";
  for (const p of form.people) {
    if (!p.name.trim()) errors[p.id] = "Enter a name.";
  }
  const isToday = !form.replay && form.date === istDate(0, now);
  for (const p of form.plans) {
    const duration = Number(p.duration_min);
    const { earliest, latest } = p.window;
    if (!p.activity.trim()) errors[p.id] = "Say what the plan is.";
    else if (!p.people.length) errors[p.id] = "Pick who is going.";
    else if (!p.usual_start || !earliest || !latest) errors[p.id] = "Fill in all three times.";
    else if (!Number.isInteger(duration) || duration < 5 || duration > 720) errors[p.id] = "Duration must be between 5 and 720 minutes.";
    else if (toMinutes(p.usual_start) + duration > 1440) errors[p.id] = "This plan runs past midnight. Start it earlier or make it shorter.";
    else if (toMinutes(latest) - toMinutes(earliest) < duration) errors[p.id] = `${duration} minutes doesn't fit between ${formatTime(earliest)} and ${formatTime(latest)}.`;
    else if (isToday && toMinutes(p.usual_start) < istMinutesNow(now)) errors[p.id] = `${formatTime(p.usual_start)} has already passed today. Choose a later time, or plan for tomorrow.`;
    else if (isToday && toMinutes(latest) - istMinutesNow(now) < duration) errors[p.id] = "There isn't enough time left today. Extend the window, or plan for tomorrow.";
  }
  return errors;
}

/** Turn the form into the exact body POST /plan expects. */
export function buildRequest(form, now = new Date()) {
  const place = form.replay ? REPLAY : { location: form.location, date: form.date };
  const isToday = !form.replay && form.date === istDate(0, now);
  return {
    location: place.location,
    date: place.date,
    replay: form.replay,
    people: form.people.map(({ id, name, type }) => ({ id, name: name.trim(), type })),
    plans: form.plans.map((p) => {
      let earliest = p.window.earliest;
      // Never offer a time that has already gone by.
      if (isToday) earliest = toHHMM(Math.max(toMinutes(earliest), istMinutesNow(now)));
      const plan = {
        id: p.id,
        activity: p.activity.trim(),
        kind: p.kind,
        usual_start: p.usual_start,
        duration_min: Number(p.duration_min),
        people: p.people,
        window: { earliest, latest: p.window.latest },
      };
      if (p.note.trim()) plan.note = p.note.trim();
      return plan;
    }),
  };
}

/** /parse response -> form people and plans (the form needs a note on every plan). */
export function fromParsed(parsed) {
  const people = (parsed.people || []).map(({ id, name, type }) => ({ id, name, type }));
  const plans = (parsed.plans || []).map((p) => ({
    id: p.id,
    activity: p.activity,
    kind: p.kind || "other",
    usual_start: p.usual_start,
    duration_min: p.duration_min,
    people: p.people,
    window: { earliest: p.window?.earliest || "06:00", latest: p.window?.latest || "20:00" },
    note: p.note || "",
  }));
  return { people, plans };
}

/** Meera's day in her own words, for the "Try an example" button. */
export const EXAMPLE_TEXT =
  "Papa has asthma and walks at 7 every morning. Aarav is 10 and has cricket from 6:30 till 8, then school from 8 to 2. I ride my bike to office at 9.";

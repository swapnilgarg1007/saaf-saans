export const STATUS_LABELS = {
  kept: "Kept",
  moved: "Moved",
  indoor_swap: "Do indoors",
  mask: "Wear N95",
};

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** "2 plans moved to cleaner air, up to 55% less PM2.5" */
export function summarise(plans) {
  const ok = plans.filter((p) => !p.error);
  const by = (status) => ok.filter((p) => p.status === status);
  const moved = by("moved");
  // Only a move to a lower number counts as "cleaner air"; a move around school or tuition may not be.
  const cleaner = moved.filter((p) => p.original_avg_pm2_5 > 0 && p.avg_pm2_5 < p.original_avg_pm2_5);
  const fitted = moved.length - cleaner.length;
  const parts = [];
  if (cleaner.length) {
    const best = Math.max(0, ...cleaner.map((p) => Math.round((100 * (p.original_avg_pm2_5 - p.avg_pm2_5)) / p.original_avg_pm2_5)));
    parts.push(`${count(cleaner.length, "plan", "plans")} moved to cleaner air${best > 0 ? `, up to ${best}% less PM2.5` : ""}`);
  }
  if (fitted) parts.push(`${count(fitted, "plan", "plans")} moved to fit the day`);
  if (by("indoor_swap").length) parts.push(`${count(by("indoor_swap").length, "plan", "plans")} better indoors`);
  if (by("mask").length) parts.push(`${count(by("mask").length, "trip needs", "trips need")} an N95`);
  const masked = ok.filter((p) => p.mask_advised && p.status !== "mask").length;
  if (masked) parts.push(`Wear an N95 for ${count(masked, "other plan", "other plans")}`);
  if (!parts.length) return ok.length ? "Your usual times are within everyone's limits" : "No plan could be scored";
  return parts.join(". ");
}

/** The backend lists up to three options and some can be unsafe. Show only safe alternatives. */
export function otherGoodTimes(plan) {
  return plan.options.filter((o) => o.verdict !== "unsafe" && o.start !== plan.suggested_start);
}

const STRICTNESS = ["asthma_heart", "pregnant", "elder", "child", "healthy_adult"];

/** Two starter questions built from the family's own plan. */
export function suggestedQuestions(request, plans, tx) {
  const questions = [];
  const people = [...request.people].sort((a, b) => STRICTNESS.indexOf(a.type) - STRICTNESS.indexOf(b.type));
  const moved = new Set(plans.filter((p) => p.status === "moved").map((p) => p.id));
  const person = people.find((x) => request.plans.some((p) => moved.has(p.id) && p.people.includes(x.id)));
  if (person) questions.push(tx ? tx.qStill(person.name) : `Can ${person.name} still go at 8?`);
  questions.push(tx ? tx.qCleanest : "What's the cleanest hour?");
  return questions;
}

/** Merge neighbouring 3-hour blocks with the same category, so labels fit on a phone. */
export function categoryRuns(timeline) {
  const runs = [];
  for (const b of timeline) {
    const last = runs.at(-1);
    if (last && last.category === b.category) last.span += 1;
    else runs.push({ category: b.category, color: b.color, start: b.start, span: 1 });
  }
  return runs;
}

/** The same CPCB-based colours the backend uses for one PM2.5 value. */
export function airColor(pm) {
  if (pm <= 60) return "green";
  if (pm <= 90) return "amber";
  return "red";
}

/** True when the plan goes out at a new time, with or without a mask. */
export const changedTime = (plan) =>
  (plan.status === "moved" || plan.status === "mask") && Boolean(plan.original_start) && plan.original_start !== plan.suggested_start;

/** Percent less PM2.5 at the new time, or null when there's nothing to compare. */
export function dropPercent(plan) {
  const before = plan.original_avg_pm2_5;
  if (!(before > 0) || !changedTime(plan)) return null;
  const drop = Math.round((100 * (before - plan.avg_pm2_5)) / before);
  return drop > 0 ? drop : null;
}

/** CPCB category name for a PM2.5 value (matches the backend's rules). */
export function airCategory(pm) {
  if (pm <= 30) return "Good";
  if (pm <= 60) return "Satisfactory";
  if (pm <= 90) return "Moderate";
  if (pm <= 120) return "Poor";
  if (pm <= 250) return "Very Poor";
  return "Severe";
}

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Smog avoided by the moved plans: exposure = PM2.5 (µg/m³) × hours outdoors, before and after.
 * Returns null when nothing moved to cleaner air.
 */
export function smogAvoided(plans) {
  const moved = plans.filter(
    (p) => !p.error && (p.status === "moved" || (p.status === "mask" && p.original_start !== p.suggested_start)) && p.original_avg_pm2_5 > p.avg_pm2_5 && p.suggested_start && p.suggested_end,
  );
  if (!moved.length) return null;
  let before = 0;
  let after = 0;
  const people = new Map();
  for (const p of moved) {
    const hours = (minutes(p.suggested_end) - minutes(p.suggested_start)) / 60;
    if (!(hours > 0)) continue;
    const b = p.original_avg_pm2_5 * hours;
    const a = p.avg_pm2_5 * hours;
    before += b;
    after += a;
    for (const name of p.people || []) {
      const x = people.get(name) || { name, before: 0, after: 0 };
      x.before += b;
      x.after += a;
      people.set(name, x);
    }
  }
  if (!(before > after)) return null;
  return {
    before: Math.round(before),
    after: Math.round(after),
    avoided: Math.round(before - after),
    pct: Math.round((100 * (before - after)) / before),
    people: [...people.values()].map((x) => ({ ...x, pct: Math.round((100 * (x.before - x.after)) / x.before) })),
  };
}

const listNames = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** "Papa breathes 55% less smog; Aarav 52% less." ("you" for Me.) */
export function smogAvoidedLine(s) {
  if (!s) return "";
  const named = s.people.map((x) => ({ ...x, name: x.name.toLowerCase() === "me" ? "You" : x.name }));
  if (named.length === 1) {
    const [x] = named;
    return `${x.name} ${x.name === "You" ? "breathe" : "breathes"} ${x.pct}% less smog during the moved plans.`;
  }
  const [first, ...rest] = named;
  const verb = first.name === "You" ? "breathe" : "breathes";
  return `${first.name} ${verb} ${first.pct}% less smog, ${listNames(rest.map((x) => `${x.name} ${x.pct}% less`))}, during the moved plans.`;
}

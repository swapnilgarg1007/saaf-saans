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
  const parts = [];
  if (moved.length) {
    const drops = moved
      .filter((p) => p.original_avg_pm2_5 > 0)
      .map((p) => Math.round((100 * (p.original_avg_pm2_5 - p.avg_pm2_5)) / p.original_avg_pm2_5));
    const best = Math.max(0, ...drops);
    parts.push(`${count(moved.length, "plan", "plans")} moved to cleaner air${best > 0 ? `, up to ${best}% less PM2.5` : ""}`);
  }
  if (by("indoor_swap").length) parts.push(`${count(by("indoor_swap").length, "plan", "plans")} better indoors`);
  if (by("mask").length) parts.push(`${count(by("mask").length, "trip needs", "trips need")} an N95`);
  if (!parts.length) return ok.length ? "Your usual times are fine" : "No plan could be scored";
  return parts.join(". ");
}

/** The backend lists up to three options and some can be unsafe. Show only safe alternatives. */
export function otherGoodTimes(plan) {
  return plan.options.filter((o) => o.verdict !== "unsafe" && o.start !== plan.suggested_start);
}

const STRICTNESS = ["asthma_heart", "elder", "child", "healthy_adult"];

/** Two starter questions built from the family's own plan. */
export function suggestedQuestions(request, plans) {
  const questions = [];
  const people = [...request.people].sort((a, b) => STRICTNESS.indexOf(a.type) - STRICTNESS.indexOf(b.type));
  const moved = new Set(plans.filter((p) => p.status === "moved").map((p) => p.id));
  const person = people.find((x) => request.plans.some((p) => moved.has(p.id) && p.people.includes(x.id)));
  if (person) questions.push(`Can ${person.name} still go at 8?`);
  questions.push("What's the cleanest hour?");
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

/** Percent less PM2.5 at the new time, or null when there's nothing to compare. */
export function dropPercent(plan) {
  const before = plan.original_avg_pm2_5;
  if (!(before > 0) || plan.status !== "moved") return null;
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

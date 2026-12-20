const JOG = /\b(?:jog\w*|run|runs|running|daud\w*)\b|दौड़/i;
const WALK = /\b(?:walk\w*|stroll\w*|tahal\w*)\b|टहल|सैर/i;
export const LENGTHS = [15, 30, 45, 60];

/** The walk or jog in a finished plan that the map is for, or null. One that can go outside comes first.
 * A commute ("Walk to school") has somewhere to be, so it doesn't get a loop. */
export function walkFor(request, result) {
  const found = [];
  for (const asked of request.plans) {
    const plan = result.plans.find((p) => p.id === asked.id);
    const mode = JOG.test(asked.activity) ? "jog" : WALK.test(asked.activity) ? "walk" : null;
    if (!mode || asked.kind === "commute" || !plan || plan.error) continue;
    const going = request.people.filter((p) => asked.people.includes(p.id));
    found.push({
      mode,
      activity: asked.activity,
      who: going.map((p) => (p.name.toLowerCase() === "me" ? "you" : p.name)).join(" and "),
      minutes: LENGTHS.reduce((a, b) => (Math.abs(b - asked.duration_min) < Math.abs(a - asked.duration_min) ? b : a)),
      slow: going.some((p) => p.type !== "healthy_adult"),
      start: plan.if_must?.start || plan.suggested_start,
      mask: Boolean(plan.mask_advised) || plan.status === "mask",
      indoors: plan.status === "indoor_swap",
      // The card names a least bad time for a family that can't skip it. The map offers only a short walk then.
      must: plan.status === "indoor_swap" && Boolean(plan.if_must),
    });
  }
  return found.find((w) => !w.indoors) || found.find((w) => w.must) || found[0] || null;
}

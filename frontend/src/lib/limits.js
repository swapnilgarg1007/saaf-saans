// The outdoor PM2.5 limits in backend/src/rules.py, used here only to draw the limit line.
// tests/lib.test.js fails if the two ever differ.
export const LIMITS = { healthy_adult: 120, child: 90, elder: 90, asthma_heart: 60 };

/** The most sensitive person who has a plan: { name, limit }, or null. */
export function strictestLimit(request, plans) {
  const planned = new Set(plans.filter((p) => !p.error).map((p) => p.id));
  const going = new Set(request.plans.filter((p) => planned.has(p.id)).flatMap((p) => p.people));
  const people = request.people.filter((p) => going.has(p.id) && LIMITS[p.type]);
  if (!people.length) return null;
  const person = people.reduce((a, b) => (LIMITS[b.type] < LIMITS[a.type] ? b : a));
  return { name: person.name.toLowerCase() === "me" ? "Your" : `${person.name}'s`, limit: LIMITS[person.type] };
}

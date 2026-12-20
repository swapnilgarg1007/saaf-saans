// The family's morning email. The addresses typed here are remembered on this device, so they are typed once.
const KEY = "saaf-saans-morning";

/** { family_id, emails: { papa: "papa@..." }, myName, plan } or null. */
export function loadMorning() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
}

export function saveMorning(value) {
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify(value));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage can be off; the email still works, but this page won't remember it */
  }
}

export const isMe = (name) => name.trim().toLowerCase() === "me";
export const keyOf = (name) => name.trim().toLowerCase();
export const listNames = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
export const looksLikeEmail = (text) => /^[^@\s,;<>"']{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(text.trim());

/** What the email is made from. "Me" means nothing to the others who read it, so it becomes a real name. */
export function morningRequest(request, myName) {
  return {
    location: request.location,
    plans: request.plans,
    people: request.people.map((p) => (isMe(p.name) ? { ...p, name: myName.trim() } : p)),
  };
}

/** Changes when the people, plans or place do, so the page can say the email is out of date. */
export const planMark = (request) => JSON.stringify([request.people.map((p) => [p.name, p.type]), request.plans, request.location?.name]);

// The family is remembered on this device only, so tomorrow's plan is one tap.
const KEY = "saaf-saans-family";

export function loadFamily() {
  try {
    const f = JSON.parse(localStorage.getItem(KEY) || "null");
    return f?.people?.length && f?.plans?.length ? f : null;
  } catch {
    return null;
  }
}

/** Adds to what is already saved, so planning again keeps the email settings. */
export function saveFamily(patch) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadFamily(), ...patch }));
  } catch {
    /* storage can be off; the app works the same without it */
  }
}

export function forgetFamily() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing was stored */
  }
}

export const listNames = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
export const looksLikeEmail = (text) => /^[^@\s,;]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(text.trim());

/** The request for the morning email. "Me" means nothing to the others who read it, so it becomes a real name. */
export function emailRequest(request, myName) {
  return { ...request, people: request.people.map((p) => (p.name.toLowerCase() === "me" ? { ...p, name: myName.trim() } : p)) };
}

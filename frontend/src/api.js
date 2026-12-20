const API_URL = (import.meta.env.VITE_API_URL || "").trim().replace(/\/+$/, "");
export const IS_MOCK = !API_URL || import.meta.env.VITE_USE_MOCK === "true";

const TIMEOUT_MS = 30000;

/** `retryWithoutAgent` is true when the server itself failed, so the rules-only plan may still work. */
export class ApiError extends Error {
  constructor(message, { retryWithoutAgent = false } = {}) {
    super(message);
    this.retryWithoutAgent = retryWithoutAgent;
  }
}

async function post(path, body) {
  let response;
  let data;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    data = await response.json().catch((e) => {
      if (e.name === "TimeoutError" || e.name === "AbortError") throw e;
      return null;
    });
  } catch (e) {
    if (e.name === "TimeoutError" || e.name === "AbortError") {
      throw new ApiError("The planner took longer than 30 seconds.", { retryWithoutAgent: true });
    }
    throw new ApiError("Can't reach the planner. Check your internet connection and try again.");
  }
  if ([400, 404, 409].includes(response.status) && data?.error) throw new ApiError(data.error);
  if (response.status === 503 && data?.code === "forecast_unavailable") throw new ApiError(data.error);
  if (response.status === 429) throw new ApiError("Too many requests right now. Wait a minute and try again.");
  if (!response.ok || !data) throw new ApiError("The planner had a problem and didn't finish.", { retryWithoutAgent: true });
  return data;
}

async function get(path) {
  let response;
  let data;
  try {
    response = await fetch(`${API_URL}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    data = await response.json().catch(() => null);
  } catch {
    throw new ApiError("Can't reach Saaf Saans. Check your internet connection and try again.");
  }
  if (!response.ok || !data) throw new ApiError(data?.error || "Couldn't open this plan.");
  return data;
}

/** Load the libraries on the server while the family fills in the form, so planning is quick. */
let warm = null;
export function warmUp() {
  if (IS_MOCK) return Promise.resolve({ map: true, mail: true });
  warm = fetch(`${API_URL}/warm`).then((r) => r.json()).catch(() => null);
  return warm;
}

/** True when the server has a walking map to show. Without one the app leaves the map out instead of showing an error. */
export async function mapReady() {
  return Boolean((await serverHas()).map);
}

/** True when the server can send the morning email. Until it's deployed, the app leaves that row out. */
export async function mailReady() {
  return Boolean((await serverHas()).mail);
}

async function serverHas() {
  return (await (warm || warmUp())) || (await warmUp()) || {};
}

/** The nearest government monitor's latest PM2.5 ({ name, provider, distance_km, pm2_5, measured_local }), or null. */
export async function getStation({ lat, lon }, signal) {
  if (IS_MOCK) return null;
  try {
    const r = await fetch(`${API_URL}/station?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`, { signal });
    return r.ok ? (await r.json()).station || null : null;
  } catch {
    return null; // the model forecast on its own is still shown
  }
}

/** A plan someone shared: { request, result, expires_at, offline? }.
 * A copy is kept on the phone, so Papa can open it again with a weak connection. */
export async function getShared(id) {
  if (IS_MOCK) return (await import("./mock/index.js")).mockShared();
  const key = `saaf-saans-shared-${id}`;
  try {
    const data = await get(`/shared/${encodeURIComponent(id)}`);
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch {
      /* storage full or off: the plan still shows */
    }
    return data;
  } catch (e) {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(key) || "null");
    } catch {
      saved = null;
    }
    if (saved && saved.expires_at * 1000 > Date.now() && /reach/i.test(e.message)) return { ...saved, offline: true };
    throw e;
  }
}

/** Save a plan the person chose to share. Returns the share id. */
export async function sharePlan(request, result, sender = "") {
  if (IS_MOCK) return "demo";
  const { share_token: token, ...plain } = result;
  const { share_id } = await post("/share", { request, result: plain, token, ...(sender ? { sender } : {}) });
  return share_id;
}

export async function planDay(request) {
  if (IS_MOCK) return (await import("./mock/index.js")).mockPlan();
  return post("/plan", request);
}

/** Plain words -> { people, plans, warnings } in the /plan request shape. */
export async function parseDay(text) {
  if (IS_MOCK) return (await import("./mock/index.js")).mockParse(text);
  try {
    return await post("/parse", { text });
  } catch (e) {
    // 503 means the model is busy; the form still works.
    if (e.retryWithoutAgent) throw new ApiError("Couldn't read that right now. Fill in the form below instead.");
    throw e;
  }
}

/** Voice briefing: { text, audio_base64, content_type, error? }. Leave out `person` for the whole family. */
export async function speak(plans, person, lang, date) {
  if (IS_MOCK) return (await import("./mock/index.js")).mockSpeak(person, lang);
  const body = { plans, lang };
  if (person) body.person = person;
  if (date) body.date = date;
  return post("/speak", body);
}

/** Signed Amazon Transcribe streaming URL for voice input: { url, sample_rate, language, max_seconds }. */
export async function listenUrl() {
  if (IS_MOCK) return { url: "mock", sample_rate: 16000, language: "en-IN or hi-IN", max_seconds: 60 };
  let response;
  try {
    response = await fetch(`${API_URL}/listen`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new ApiError("Can't reach the planner. Check your connection, or type instead.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.url) throw new ApiError(data?.error || "Voice input isn't available right now. Please type instead.");
  return data;
}

export async function ask(request, plans, question) {
  if (IS_MOCK) return (await import("./mock/index.js")).mockAsk(question);
  const { answer } = await post("/ask", { request, plans, question });
  return answer;
}

/** Loops near a place: { routes, style }. `style` is the Amazon Location map for the browser. */
export async function findRoutes({ lat, lon, mode, minutes, slow }) {
  if (IS_MOCK) {
    const [{ sampleRoutes }, { lineLength }] = await Promise.all([import("./mock/route.js"), import("./lib/track.js")]);
    return sampleRoutes({ mode, minutes, slow }, lineLength);
  }
  let found;
  try {
    found = await post("/route", { lat, lon, mode, minutes, slow });
  } catch (e) {
    if (e.retryWithoutAgent) throw new ApiError("Routes aren't available right now. Please try again in a minute.");
    throw e;
  }
  if (!found.style) throw new ApiError("The map isn't set up yet.");
  return found;
}

/** The family's morning email: "" turns it on or changes it, "/status" says who has confirmed, "/send" sends today's now, "/stop" ends it. */
export async function familyEmail(action, body) {
  if (IS_MOCK) return { family_id: "demo", people: (body.emails || []).map((email) => ({ email, state: "waiting" })) };
  try {
    return await post(`/family${action}`, body);
  } catch (e) {
    if (e.retryWithoutAgent) throw new ApiError("The morning email isn't available right now. Please try again in a minute.");
    throw e;
  }
}

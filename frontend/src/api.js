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
  if (response.status === 400 && data?.error) throw new ApiError(data.error);
  if (response.status === 429) throw new ApiError("Too many requests right now. Wait a minute and try again.");
  if (!response.ok || !data) throw new ApiError("The planner had a problem and didn't finish.", { retryWithoutAgent: true });
  return data;
}

export async function planDay(request) {
  if (IS_MOCK) return (await import("./mock/index.js")).mockPlan();
  return post("/plan", request);
}

export async function ask(request, plans, question) {
  if (IS_MOCK) return (await import("./mock/index.js")).mockAsk(question);
  const { answer } = await post("/ask", { request, plans, question });
  return answer;
}

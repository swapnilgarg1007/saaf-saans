// Mock mode: a saved, real /plan response for sample-request.json, so the app runs with no backend.
import response from "./plan-response.json";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function mockPlan() {
  await wait(1200);
  return structuredClone(response);
}

export async function mockAsk(question) {
  await wait(700);
  const q = question.toLowerCase();
  if (q.includes("clean") || q.includes("best")) {
    return "The cleanest hour is 3 PM to 4 PM, at about 41 µg/m³ of PM2.5. Anything between 1 PM and 5 PM is far better than the morning.";
  }
  if (q.includes("papa") && /\b8\b/.test(q)) {
    return "Better not. At 8 AM PM2.5 is forecast at about 93 µg/m³, which is Poor and above Papa's limit of 60. 3 PM is the better time, at about 41.";
  }
  return "Mock mode only has answers for the two suggested questions. Connect the backend to ask anything.";
}

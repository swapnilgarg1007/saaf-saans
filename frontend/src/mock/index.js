// Mock mode: a saved, real /plan response for sample-request.json, so the app runs with no backend.
import response from "./plan-response.json";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function mockPlan() {
  await wait(1200);
  // "demo" opens mockShared(), so the share flow works without a backend.
  return { ...structuredClone(response), share_id: "demo" };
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

export async function mockParse() {
  await wait(900);
  const sample = (await import("./sample-request.json")).default;
  return { people: structuredClone(sample.people), plans: structuredClone(sample.plans), warnings: [] };
}

const MOCK_LINES = {
  hi: {
    Papa: "नमस्ते! शनिवार की साफ़ साँस योजना। Papa, Morning walk सुबह 7 बजे की जगह दोपहर 3 बजे कीजिए। तब हवा लगभग 55 प्रतिशत साफ़ होगी। अपना ध्यान रखिए।",
    Aarav: "नमस्ते! शनिवार की साफ़ साँस योजना। Aarav, Cricket practice सुबह साढ़े 6 बजे की जगह दोपहर 3 बजे कीजिए। तब हवा लगभग 52 प्रतिशत साफ़ होगी। अपना ध्यान रखिए।",
    Meera: "नमस्ते! शनिवार की साफ़ साँस योजना। Meera, Bike commute सुबह 9 बजे ही रखिए। इसे बदलने की ज़रूरत नहीं है। अपना ध्यान रखिए।",
  },
  en: {
    Papa: "Hello! Here is the Saaf Saans plan for Saturday. Papa, please do your morning walk at 3 PM instead of 7 AM. The air will be about 55 percent cleaner. Take care.",
    Aarav: "Hello! Here is the Saaf Saans plan for Saturday. Aarav, please do your cricket practice at 3 PM instead of 6:30 AM. The air will be about 52 percent cleaner. Take care.",
    Meera: "Hello! Here is the Saaf Saans plan for Saturday. Meera, keep your bike commute at 9 AM. There's no need to move it. Take care.",
  },
};

export async function mockSpeak(person, lang = "hi") {
  // The preview can carry real recordings from Amazon Polly.
  const recorded = globalThis.SAAF_VOICES?.[`${lang}:${person || "all"}`];
  if (recorded) return recorded;
  await wait(600);
  const lines = MOCK_LINES[lang] || MOCK_LINES.hi;
  const text = person ? lines[person] || Object.values(lines)[0] : Object.values(lines).join(" ");
  return { text, audio_base64: null, content_type: null, error: "Voice plays with the live API. This is the text it would read." };
}

export async function mockShared() {
  await wait(500);
  const request = structuredClone((await import("./sample-request.json")).default);
  return { request: { ...request, replay: false }, result: structuredClone(response), expires_at: Math.floor(Date.now() / 1000) + 7 * 86400 };
}

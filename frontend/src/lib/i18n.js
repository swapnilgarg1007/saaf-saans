// Interface text for the results page. The shared page opens in Hindi, because it is usually
// sent to Papa or Dadi; the family can switch it to English.
import { formatTime } from "./time.js";

/** "07:00" -> "सुबह 7 बजे", "15:30" -> "दोपहर साढ़े 3 बजे" (same wording as the spoken briefing). */
export function timeHi(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const h12 = h % 12 || 12;
  const period = h >= 4 && h <= 11 ? "सुबह" : h >= 12 && h <= 15 ? "दोपहर" : h >= 16 && h <= 18 ? "शाम" : "रात";
  if (m === 0) return `${period} ${h12} बजे`;
  if (m === 30) return h12 === 1 ? `${period} डेढ़ बजे` : h12 === 2 ? `${period} ढाई बजे` : `${period} साढ़े ${h12} बजे`;
  if (m === 15) return `${period} सवा ${h12} बजे`;
  if (m === 45) return `${period} पौने ${(h12 % 12) + 1} बजे`;
  return `${period} ${h12} बजकर ${m} मिनट`;
}

const STRINGS = {
  en: {
    status: { kept: "Kept", moved: "Moved", indoor_swap: "Do indoors", mask: "Wear N95" },
    indoors: "Indoors",
    until: (t) => `until ${formatTime(t)}`,
    time: formatTime,
    chosenAgent: "Chosen by Nova Lite",
    chosenRules: "Chosen by rules",
    hear: "Hear the plan",
    hearNote: "For family members who'd rather listen than read. Spoken by Amazon Polly.",
    playFor: (name) => `Play for ${name === "Me" ? "me" : name}`,
    playAll: "Play for the whole family",
    sharedWith: "Someone in your family shared this plan with you.",
    keptUntil: (d) => ` It's kept until ${d}.`,
    ownDay: "Plan your own day",
    edit: "Edit plans",
    uiLang: "Page language",
    air: (cat, pm, indoors) => `${cat}, ${pm} µg/m³ ${indoors ? "outdoors at the cleanest time" : "on average"}`,
    date: (iso) => new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`)),
  },
  hi: {
    status: { kept: "समय वही", moved: "समय बदला", indoor_swap: "घर के अंदर", mask: "N95 पहनें" },
    indoors: "घर के अंदर",
    until: (t) => `${timeHi(t)} तक`,
    time: timeHi,
    chosenAgent: "Nova Lite ने चुना",
    chosenRules: "नियमों ने चुना",
    hear: "योजना सुनिए",
    hearNote: "पढ़ने की जगह सुनना हो तो। आवाज़ Amazon Polly की है।",
    playFor: (name) => (name === "Me" ? "मेरे लिए सुनिए" : `${name} के लिए सुनिए`),
    playAll: "पूरे परिवार के लिए सुनिए",
    sharedWith: "परिवार के किसी सदस्य ने यह योजना आपको भेजी है।",
    keptUntil: (d) => ` यह ${d} तक रहेगी।`,
    ownDay: "अपना दिन प्लान कीजिए",
    edit: "योजना बदलिए",
    uiLang: "पेज की भाषा",
    air: (cat, pm, indoors) => `${cat}, ${pm} µg/m³ ${indoors ? "सबसे साफ़ समय पर बाहर" : "औसत"}`,
    date: (iso) => new Intl.DateTimeFormat("hi-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`)),
  },
};

export const CATEGORY_HI = { Good: "अच्छा", Satisfactory: "संतोषजनक", Moderate: "मध्यम", Poor: "ख़राब", "Very Poor": "बहुत ख़राब", Severe: "गंभीर" };

export function t(lang) {
  return STRINGS[lang] || STRINGS.en;
}

/** Headline for the shared page in Hindi. */
export function summaryHi(plans, date) {
  const ok = plans.filter((p) => !p.error);
  const n = (s) => ok.filter((p) => p.status === s).length;
  const parts = [];
  if (n("moved")) parts.push(`${n("moved")} योजना का समय बदला`);
  if (n("indoor_swap")) parts.push(`${n("indoor_swap")} घर के अंदर`);
  if (n("mask")) parts.push(`${n("mask")} में N95 पहनें`);
  const masked = ok.filter((p) => p.mask_advised && p.status !== "mask").length;
  if (masked) parts.push(`${masked} और में N95 पहनें`);
  if (!parts.length) return ok.length ? "रोज़ का समय सबकी सीमा के अंदर है" : "कोई योजना नहीं बन सकी";
  // The weekday, not "today": a plan is usually shared the evening before.
  const day = new Intl.DateTimeFormat("hi-IN", { weekday: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  return `${day} की योजना: ${parts.join(", ")}`;
}

// Interface text for the results page. The shared page opens in Hindi, because it is usually
// sent to Papa or Dadi; the family can switch it to English.
import { formatTime } from "./time.js";
import { smogAvoidedLine } from "./summary.js";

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
    chosenAgent: "Chosen by Nova Pro",
    chosenRules: "Chosen by rules",
    chosenAgentChecked: "Chosen by Nova Pro · reason from the rules",
    hear: "Hear the plan",
    hearNote: "For family members who'd rather listen than read. Spoken by Amazon Polly.",
    playFor: (name) => `Play for ${name === "Me" ? "me" : name}`,
    playAll: "Play for the whole family",
    sharedWith: "Someone in your family shared this plan with you.",
    keptUntil: (d) => ` It's kept until ${d}.`,
    ownDay: "Plan your own day",
    edit: "Edit plans",
    uiLang: "Page language",
    chartTitle: "The day's smog, and where your plans went",
    cleanest: (a, z) => `Cleanest from ${formatTime(a)} to ${formatTime(z)}`,
    chartKey: "Higher means dirtier. Numbers are PM2.5 in µg/m³, averaged over 3 hours. The shaded hours are the cleanest.",
    limitOf: (name, limit) => `${name === "Me" ? "Your" : `${name}'s`} limit ${limit}`,
    category: (c) => c,
    categoryShort: (c) => ({ Satisfactory: "Satisf.", Moderate: "Mod.", "Very Poor": "V. poor" })[c] || c,
    laneIndoors: "Indoors instead",
    laneKept: (t) => `${formatTime(t)}, kept`,
    laneMask: (t) => `${formatTime(t)}, with an N95`,
    movedFrom: (t) => `moved from ${formatTime(t)} to `,
    span: (a, z) => `${formatTime(a)} to ${formatTime(z)}`,
    was: "Was ",
    now: "now ",
    mustTitle: "If you must go out",
    must: (m) =>
      `${formatTime(m.start)} is the least bad time: about ${Math.round(m.avg_pm2_5)} µg/m³${
        m.instead_of ? ` instead of ${Math.round(m.instead_of)} at ${formatTime(m.usual_start)}` : ""
      }, still above the limit. Keep it short and wear an N95.`,
    calendar: "Add to calendar",
    whyTitle: "Why this time?",
    whyIndoors: "Why indoors?",
    whyIntro: (names, limit, agent, kept) =>
      `Fixed rules scored every start time against ${names.map((n) => (n === "Me" ? "your" : `${n}'s`)).join(" and ")} limit of ${limit} µg/m³ and offered these. ${
        agent ? "Nova Pro picked one, and code checked every time and number in its reason against this list." : kept ? "The usual time is close enough to the cleanest, so it stays." : "The rules picked the cleanest that fits."
      }`,
    verdict: { good: "within the ideal level", ok: "within the limit", unsafe: "above the limit" },
    picked: "(picked)",
    cardsNote: (agent, demo) =>
      agent
        ? "Fixed rules scored the air and listed the safe choices. Amazon Nova Pro on Bedrock picked from them and wrote each reason; code checked every time and number, and used the rules' wording where a reason didn't pass."
        : demo
          ? "Fixed rules scored the air, chose these times and wrote the reasons."
          : "Fixed rules scored the air, chose these times and wrote the reasons (Amazon Nova Pro wasn't reached this time).",
    avoidedHead: (pct) => `${pct}% less PM2.5 breathed outdoors`,
    avoidedLine: smogAvoidedLine,
    avoidedHow: "Exposure is the PM2.5 level times the hours spent outside, before and after the moves.",
    askTitle: "Ask about this plan",
    askHint: "Ask about this plan…",
    askLabel: "Your question",
    ask: "Ask",
    askWait: "Checking the forecast…",
    qStill: (name) => `Can ${name === "Me" ? "I" : name} still go at 8?`,
    qCleanest: "What's the cleanest hour?",
    offline: "No internet right now, so this is the copy saved on this phone. Voice needs a connection.",
    savedDay: (day) => `Saved demo day: a real Delhi forecast saved on 18 December 2026, for ${day}.`,
    otherDay: (asked, got) => `There's no forecast for ${asked} yet. This is ${got}.`,
    air: (cat, pm, indoors) => `${cat}, ${pm} µg/m³ ${indoors ? "outdoors at the cleanest time" : "on average"}`,
    date: (iso) => new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`)),
  },
  hi: {
    status: { kept: "समय वही", moved: "समय बदला", indoor_swap: "घर के अंदर", mask: "N95 पहनें" },
    indoors: "घर के अंदर",
    until: (t) => `${timeHi(t)} तक`,
    time: timeHi,
    chosenAgent: "Nova Pro ने चुना",
    chosenRules: "नियमों ने चुना",
    chosenAgentChecked: "Nova Pro ने चुना · कारण नियमों से",
    hear: "योजना सुनिए",
    hearNote: "पढ़ने की जगह सुनना हो तो। आवाज़ Amazon Polly की है।",
    playFor: (name) => (name === "Me" ? "मेरे लिए सुनिए" : `${name} के लिए सुनिए`),
    playAll: "पूरे परिवार के लिए सुनिए",
    sharedWith: "परिवार के किसी सदस्य ने यह योजना आपको भेजी है।",
    keptUntil: (d) => ` यह ${d} तक रहेगी।`,
    ownDay: "अपना दिन प्लान कीजिए",
    edit: "योजना बदलिए",
    uiLang: "पेज की भाषा",
    chartTitle: "दिन भर की धुंध, और आपकी योजनाएँ",
    cleanest: (a, z) => `सबसे साफ़: ${timeHi(a)} से ${timeHi(z)}`,
    chartKey: "जितना ऊँचा, उतनी ख़राब हवा। अंक 3 घंटे का औसत PM2.5 हैं (µg/m³)। हल्के रंग वाले घंटे सबसे साफ़ हैं।",
    limitOf: (name, limit) => `${name === "Me" ? "आपकी" : `${name} की`} सीमा ${limit}`,
    category: (c) => CATEGORY_HI[c] || c,
    categoryShort: (c) => ({ Satisfactory: "ठीक", "Very Poor": "ज़्यादा ख़राब" })[c] || CATEGORY_HI[c] || c,
    laneIndoors: "घर के अंदर",
    laneKept: (t) => `${timeHi(t)}, वही`,
    laneMask: (t) => `${timeHi(t)}, N95 के साथ`,
    movedFrom: (t) => `${timeHi(t)} से बदलकर `,
    span: (a, z) => `${timeHi(a)} से ${timeHi(z)}`,
    was: "पहले ",
    now: "अब ",
    mustTitle: "अगर जाना बहुत ज़रूरी हो",
    must: (m) =>
      `${timeHi(m.start)} हवा सबसे कम ख़राब होगी: लगभग ${Math.round(m.avg_pm2_5)} µg/m³${
        m.instead_of ? `, जबकि ${timeHi(m.usual_start)} ${Math.round(m.instead_of)}` : ""
      }। यह फिर भी सीमा से ज़्यादा है। थोड़ी देर के लिए जाइए और N95 पहनिए।`,
    calendar: "कैलेंडर में जोड़िए",
    whyTitle: "यही समय क्यों?",
    whyIndoors: "घर के अंदर क्यों?",
    whyIntro: (names, limit, agent, kept) =>
      `तय नियमों ने हर समय को ${names.map((n) => (n === "Me" ? "आप" : n)).join(" और ")} की सीमा ${limit} µg/m³ से जाँचा और ये समय दिए। ${
        agent ? "Nova Pro ने इनमें से एक चुना, और कोड ने उसका हर समय और अंक इस सूची से मिलाया।" : kept ? "रोज़ का समय सबसे साफ़ समय के क़रीब है, इसलिए वही रहा।" : "नियमों ने सबसे साफ़ समय चुना।"
      }`,
    verdict: { good: "बहुत अच्छा", ok: "सीमा के अंदर", unsafe: "सीमा से ज़्यादा" },
    picked: "(चुना गया)",
    cardsNote: (agent) =>
      agent
        ? "हवा की जाँच तय नियमों ने की और सुरक्षित विकल्प दिए। Amazon Nova Pro ने उनमें से चुना और कारण लिखा; हर समय और आँकड़े की जाँच कोड ने की।"
        : "हवा की जाँच और समय का चुनाव, दोनों तय नियमों ने किए।",
    avoidedHead: (pct) => `बाहर साँस में ${pct}% कम PM2.5`,
    avoidedLine: (s) => `${s.people.map((x) => `${x.name.toLowerCase() === "me" ? "आप" : x.name}: ${x.pct}% कम`).join(", ")}।`,
    avoidedHow: "यह PM2.5 और बाहर बिताए घंटों का गुणा है, समय बदलने से पहले और बाद में।",
    askTitle: "इस योजना के बारे में पूछिए",
    askHint: "अपना सवाल लिखिए…",
    askLabel: "आपका सवाल",
    ask: "पूछिए",
    askWait: "पूर्वानुमान देख रहे हैं…",
    qStill: (name) => (name === "Me" ? "क्या मैं 8 बजे जा सकता हूँ?" : `क्या ${name} 8 बजे जा सकते हैं?`),
    qCleanest: "सबसे साफ़ हवा कब होगी?",
    offline: "अभी इंटरनेट नहीं है, इसलिए यह इस फ़ोन पर सहेजी हुई कॉपी है। आवाज़ के लिए इंटरनेट चाहिए।",
    savedDay: (day) => `यह डेमो दिन है: ${day} के लिए दिल्ली का असली पूर्वानुमान, जो 18 दिसंबर 2026 को सहेजा गया था।`,
    otherDay: (asked, got) => `${asked} का पूर्वानुमान अभी नहीं है। यह ${got} का है।`,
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
  if (n("moved")) parts.push(`${n("moved")} ${n("moved") === 1 ? "योजना" : "योजनाओं"} का समय बदला`);
  if (n("indoor_swap")) parts.push(`${n("indoor_swap")} घर के अंदर`);
  if (n("mask")) parts.push(`${n("mask")} में N95 पहनें`);
  const masked = ok.filter((p) => p.mask_advised && p.status !== "mask").length;
  if (masked) parts.push(`${masked} और में N95 पहनें`);
  if (!parts.length) return ok.length ? "रोज़ का समय सबकी सीमा के अंदर है" : "कोई योजना नहीं बन सकी";
  // The weekday, not "today": a plan is usually shared the evening before.
  const day = new Intl.DateTimeFormat("hi-IN", { weekday: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  return `${day} की योजना: ${parts.join(", ")}`;
}

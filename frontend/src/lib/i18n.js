// Interface text for the results page. The shared page opens in Hindi, because it is usually
// sent to Papa or Dadi; the family can switch it to English.
import { smogAvoided, summarise } from "./summary.js";
import { formatDate, formatTime } from "./time.js";
import { stationNote } from "./station.js";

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

/** Short form for the chart, where "सुबह साढ़े 6 बजे" doesn't fit: "सुबह 6:30", "दोपहर 3 बजे". */
export function timeHiShort(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return m ? `${timeHi(`${h}:00`).split(" ")[0]} ${h % 12 || 12}:${String(m).padStart(2, "0")}` : timeHi(`${h % 24}:00`);
}

// The family types names and activities in English. Show the common ones in Hindi and leave the rest as typed.
// Each pattern matches the whole activity, so "Walk to school" isn't cut down to "walk".
const ACTIVITIES_HI = [
  [/^(morning |evening |daily )?walk(ing)?$/i, "सैर"],
  [/^cricket( practice| match)?$/i, "क्रिकेट"],
  [/^football( practice| match)?$/i, "फ़ुटबॉल"],
  [/^badminton( practice)?$/i, "बैडमिंटन"],
  [/^(morning |evening )?yoga$/i, "योग"],
  [/^(morning |evening )?(run|running|jog|jogging)$/i, "दौड़"],
  [/^cycling$/i, "साइकिल चलाना"],
  [/^(bike|motorbike) (commute|ride to (the )?office|ride to work)$/i, "बाइक से ऑफ़िस जाना"],
  [/^scooter (commute|ride to (the )?office|ride to work)$/i, "स्कूटर से ऑफ़िस जाना"],
  [/^(office )?commute$/i, "ऑफ़िस जाना"],
];
const NAMES_HI = { papa: "पापा", mummy: "मम्मी", mumma: "मम्मा", maa: "माँ", dadi: "दादी", dada: "दादा", nani: "नानी", nana: "नाना", didi: "दीदी", bhaiya: "भैया", me: "मैं" };
const CITIES_HI = { Delhi: "दिल्ली", Noida: "नोएडा", Gurugram: "गुरुग्राम", Lucknow: "लखनऊ", Kanpur: "कानपुर", Patna: "पटना", Jaipur: "जयपुर", Chandigarh: "चंडीगढ़", Amritsar: "अमृतसर", Ludhiana: "लुधियाना" };

export const activityHi = (name) => ACTIVITIES_HI.find(([re]) => re.test(name.trim()))?.[1] || name;
export const nameHi = (name) => NAMES_HI[name.trim().toLowerCase()] || name;

/** The Hindi line comes from the backend with the names as typed. Use the same Hindi words as the rest of the page. */
export function lineHi(plan) {
  let line = plan.line_hi.replace(plan.activity, activityHi(plan.activity));
  for (const n of plan.people) {
    if (n.toLowerCase() !== "me") line = line.replace(n, nameHi(n));
  }
  return line;
}

const isMe = (name) => name.toLowerCase() === "me";
const joinEn = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);
const TICKS_HI = { 0: "रात 12", 3: "3", 6: "सुबह 6", 9: "9", 12: "दोपहर 12", 15: "3", 18: "शाम 6", 21: "9" };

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
    activity: (name) => name,
    person: (name) => name,
    city: (name) => name,
    category: (name) => name,
    why: "Why?",
    whyAgent: "Fixed rules found the safe times. Amazon Nova Lite picked this one and wrote the reason.",
    whyRules: "Chosen by fixed rules, which also wrote the reason.",
    limit: (n) => `The limit for this plan is ${n} µg/m³, set by the most sensitive person going.`,
    others: "Other times within the limit",
    noPlan: "No forecast fits this plan's window. Edit the plan and give it a wider window.",
    plans: "Your plans",
    playTop: "Play the plan",
    playTopNote: "Spoken by Amazon Polly",
    chart: {
      title: "The day's smog, and where your plans went",
      cleanest: (a, b) => `Cleanest from ${formatTime(a)} to ${formatTime(b)}`,
      time: formatTime,
      tick: (h) => formatTime(`${h}:00`),
      short: (cat) => ({ Satisfactory: "Satisf.", Moderate: "Mod.", "Very Poor": "V. poor" })[cat] || cat,
      limit: (owner) => `${owner} limit`,
      indoors: "Indoors instead",
      kept: ", kept",
      mask: ", with an N95",
      moved: (t) => `moved from ${formatTime(t)} to `,
      block: (a, b, cat) => `${formatTime(a)} to ${formatTime(b)}: ${cat}, PM2.5`,
      range: (a, b) => `${formatTime(a)} to ${formatTime(b)}`,
      key: "Higher means dirtier. Numbers are PM2.5 in µg/m³, averaged over 3 hours. The shaded hours are the cleanest.",
      exposure: (s) => `Smog breathed during the moved plans: ${s.before} → ${s.after} µg/m³·h (PM2.5 times the hours outside).`,
    },
    compare: (a, b, x, y, pct) => `PM2.5 about ${x} at ${formatTime(a)}, about ${y} at ${formatTime(b)}: ${pct}% less.`,
    chat: {
      title: "Ask about this plan",
      pending: "Checking the forecast…",
      label: "Your question",
      hint: "Ask about this plan…",
      send: "Ask",
      stillGo: (name) => `Can ${name} still go at 8?`,
      cleanest: "What's the cleanest hour?",
      you: "You: ",
    },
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
    playFor: (name) => (name === "Me" ? "मेरे लिए सुनिए" : `${nameHi(name)} के लिए सुनिए`),
    playAll: "पूरे परिवार के लिए सुनिए",
    sharedWith: "परिवार के किसी सदस्य ने यह योजना आपको भेजी है।",
    keptUntil: (d) => ` यह ${d} तक रहेगी।`,
    ownDay: "अपना दिन प्लान कीजिए",
    edit: "योजना बदलिए",
    uiLang: "पेज की भाषा",
    air: (cat, pm, indoors) => `${cat}, ${pm} µg/m³ ${indoors ? "सबसे साफ़ समय पर बाहर" : "औसत"}`,
    activity: activityHi,
    person: nameHi,
    city: (name) => CITIES_HI[name] || name,
    category: (name) => CATEGORY_HI[name] || name,
    why: "यह समय क्यों?",
    whyAgent: "तय नियमों ने सुरक्षित समय निकाले। Amazon Nova Lite ने उनमें से यह समय चुना।",
    whyRules: "यह समय तय नियमों से चुना गया है।",
    limit: (n) => `इस योजना की सीमा ${n} µg/m³ है। यह जाने वालों में सबसे संवेदनशील व्यक्ति के हिसाब से है।`,
    others: "सीमा के अंदर और समय",
    noPlan: "इस योजना के समय के लिए पूर्वानुमान नहीं है। योजना का समय बढ़ाकर फिर से देखिए।",
    plans: "योजनाएँ",
    disclaimer: "यह सलाह हवा के पूर्वानुमान पर आधारित है। यह डॉक्टरी सलाह नहीं है।",
    playTop: "योजना सुनिए",
    playTopNote: "आवाज़ Amazon Polly की है",
    chart: {
      title: "दिन भर का धुआँ और आपकी योजनाएँ",
      cleanest: (a, b) => `सबसे साफ़ हवा ${timeHi(a)} से ${timeHi(b)} तक`,
      time: timeHiShort,
      tick: (h) => TICKS_HI[h],
      short: (cat) => ({ Satisfactory: "ठीक" })[cat] || CATEGORY_HI[cat] || cat,
      limit: (owner) => (owner === "Your" ? "आपकी सीमा" : `${nameHi(owner.replace(/'s$/, ""))} की सीमा`),
      indoors: "घर के अंदर",
      kept: ", समय वही",
      mask: ", N95 पहनें",
      moved: (t) => `${timeHi(t)} की जगह `,
      block: (a, b, cat) => `${timeHi(a)} से ${timeHi(b)}: ${CATEGORY_HI[cat] || cat}, PM2.5`,
      range: (a, b) => `${timeHi(a)} से ${timeHi(b)}`,
      key: "जितना ऊपर, हवा उतनी ख़राब। नंबर PM2.5 के हैं (µg/m³, 3 घंटे का औसत)। हल्के रंग वाला हिस्सा सबसे साफ़ समय है।",
      exposure: (s) => `बदले हुए समय में साँस के साथ जाने वाला धुआँ: ${s.before} → ${s.after} µg/m³·h (PM2.5 × बाहर के घंटे)।`,
    },
    compare: (a, b, x, y, pct) => `${timeHi(a)} PM2.5 लगभग ${x}, ${timeHi(b)} लगभग ${y}: ${pct}% कम।`,
    chat: {
      title: "इस योजना के बारे में पूछिए",
      pending: "पूर्वानुमान देख रहे हैं…",
      label: "आपका सवाल",
      hint: "अपना सवाल लिखिए…",
      send: "पूछिए",
      stillGo: (name) => `क्या ${nameHi(name)} सुबह 8 बजे जा सकते हैं?`,
      cleanest: "सबसे साफ़ हवा कब होगी?",
      you: "आप: ",
    },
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

/** The one result that matters, for the people whose plans moved to cleaner air. Null when none did. */
function cleanerAir(plans) {
  const s = smogAvoided(plans);
  const people = (s?.people.filter((x) => x.pct > 0) || []).sort((a, b) => b.pct - a.pct);
  if (!people.length) return null;
  const moved = plans.filter((p) => !p.error && p.status === "moved" && p.original_avg_pm2_5 > p.avg_pm2_5);
  return { people, only: moved.length === 1 && people.length === 1 ? moved[0] : null };
}

/** "45% less smog on Papa's morning walk". It names the plan, because the rest of the day's air hasn't changed. */
export function headline(plans, date, lang) {
  const air = cleanerAir(plans);
  if (!air) return lang === "hi" ? summaryHi(plans, date) : summarise(plans);
  const { people, only } = air;
  const best = Math.max(...people.map((x) => x.pct));
  if (lang === "hi") {
    const who = (x) => (isMe(x.name) ? "आपके लिए" : `${nameHi(x.name)} के लिए`);
    if (people.length > 2) return `${people.length} लोगों के लिए ${best}% तक कम धुआँ`;
    return `${people.map((x) => `${who(x)} ${x.pct}%`).join(" और ")} कम धुआँ`;
  }
  if (only) return `${people[0].pct}% less smog on ${isMe(people[0].name) ? "your" : `${people[0].name}'s`} ${lower(only.activity)}`;
  if (people.length > 2) return `Up to ${best}% less smog for ${people.length} people`;
  const who = (x) => (isMe(x.name) ? "you" : x.name);
  const [a, b] = people;
  return `${a.pct}% less smog for ${who(a)}${b ? `, ${b.pct}% less for ${who(b)}` : ""}`;
}

/** What else the family must know, under the headline: plans that go indoors, and who needs a mask. */
export function alsoLine(plans, lang) {
  if (!cleanerAir(plans)) return ""; // the headline already counts these
  const ok = plans.filter((p) => !p.error);
  const hi = lang === "hi";
  const list = (group) => {
    if (group.length > 2) return hi ? `${group.length} योजनाएँ` : `${group.length} plans`;
    const names = group.map((p) => (hi ? activityHi(p.activity) : lower(p.activity)));
    return hi ? names.join(" और ") : joinEn(names);
  };
  const indoors = ok.filter((p) => p.status === "indoor_swap");
  const masks = ok.filter((p) => p.status === "mask" || p.mask_advised);
  const failed = plans.length - ok.length;
  const parts = [];
  if (indoors.length) parts.push(hi ? `घर के अंदर: ${list(indoors)}।` : `Do ${list(indoors)} indoors.`);
  if (masks.length) parts.push(hi ? `N95 पहनिए: ${list(masks)}।` : `Wear an N95 for ${list(masks)}.`);
  if (failed) parts.push(hi ? `${failed} योजना नहीं बन सकी।` : `${failed} ${failed === 1 ? "plan" : "plans"} couldn't be fitted.`);
  return parts.join(" ");
}

/** Say so plainly whenever the numbers aren't the live forecast the family asked for. */
export function forecastNotice(request, result, mock, lang) {
  const hi = lang === "hi";
  const day = hi ? STRINGS.hi.date(result.date) : formatDate(result.date);
  if (mock) return "Mock data: this is always the saved result for Meera's family in Delhi. Your own entries aren't used.";
  if (request.replay) {
    return hi
      ? `यह डेमो है: दिल्ली का असली पूर्वानुमान, 18 दिसंबर 2026 को सहेजा गया, ${day} के लिए।`
      : `Saved demo day: a real Delhi forecast saved on 18 December 2026, for ${day}.`;
  }
  if (result.date !== request.date) {
    return hi ? `${STRINGS.hi.date(request.date)} का पूर्वानुमान अभी नहीं आया है। यह ${day} का है।` : `There's no forecast for ${formatDate(request.date)} yet. This is ${day}.`;
  }
  return "";
}

export function stationLine(station, lang) {
  if (lang !== "hi" || !station) return stationNote(station);
  const first = `पास के सरकारी मॉनिटर (${station.name}, ${station.distance_km} किमी दूर) ने ${timeHi(station.measured_local)} ${station.pm2_5} µg/m³ नापा, जबकि पूर्वानुमान ${station.model_pm2_5} था।`;
  if (!(station.ratio > 1)) return `${first} सुरक्षा के लिए हमने ज़्यादा वाला नंबर रखा है।`;
  return `${first} ${station.applies_to_plan_day ? "अगले कुछ घंटों का पूर्वानुमान उसी हिसाब से बढ़ाया गया है।" : "आज की रीडिंग से कल का पूर्वानुमान बहुत कम बदलता है।"}`;
}

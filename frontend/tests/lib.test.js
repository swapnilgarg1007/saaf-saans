import { cleanestAhead, OPENING_DATE, OPENING_HOURS, pmAt } from "../src/lib/openingDay.js";
import { durationOptions, formatDuration, timeOptions } from "../src/lib/options.js";
import { cleanestStretch } from "../src/lib/dayCurve.js";
import { LIMITS, strictestLimit } from "../src/lib/limits.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildRequest, nextId, validate } from "../src/lib/request.js";
import { categoryRuns, otherGoodTimes, suggestedQuestions, summarise } from "../src/lib/summary.js";
import { formatTime, friendlyTimes, istDate } from "../src/lib/time.js";

const load = (name) => JSON.parse(readFileSync(new URL(`../src/mock/${name}.json`, import.meta.url), "utf8"));
const sample = load("sample-request");
const response = load("plan-response");
const form = {
  ...sample,
  replay: false,
  plans: sample.plans.map((p) => ({ note: "", ...p })),
};
const noonIST = new Date("2026-12-19T06:30:00Z");
const dayBefore = new Date("2026-12-18T06:30:00Z");

test("times read naturally", () => {
  assert.equal(formatTime("06:30"), "6:30 AM");
  assert.equal(formatTime("24:00"), "12 AM");
  assert.equal(friendlyTimes("from 07:00 to 15:00."), "from 7\u00a0AM to 3\u00a0PM.");
  assert.equal(friendlyTimes("at 8:00 AM"), "at 8:00 AM");
});

test("dates use India time", () => {
  assert.equal(istDate(0, new Date("2026-12-18T20:00:00Z")), "2026-12-19");
});

test("the form sends the sample request unchanged", () => {
  assert.deepEqual(validate(form, dayBefore), {});
  assert.deepEqual(buildRequest(form, dayBefore), { ...sample, replay: false });
});

test("a passed usual time is fine if the window still has room; the window is trimmed", () => {
  assert.equal(validate(form, noonIST).a1, undefined);
  assert.match(validate(form, noonIST).a3, /isn't enough time left/);
  const late = { ...form, plans: [{ ...form.plans[1], usual_start: "16:00" }] };
  assert.deepEqual(validate(late, noonIST), {});
  assert.equal(buildRequest(late, noonIST).plans[0].window.earliest, "12:00");
});

test("a plan needs people and a window it fits in", () => {
  const bad = { ...form, plans: [{ ...form.plans[0], people: [] }, { ...form.plans[1], window: { earliest: "07:00", latest: "07:30" } }] };
  const errors = validate(bad, dayBefore);
  assert.match(errors.a1, /who is going/);
  assert.match(errors.a2, /doesn't fit/);
});

test("summary, options and questions come from the response", () => {
  assert.equal(summarise(response.plans), "2 plans moved to cleaner air, up to 55% less PM2.5");
  assert.deepEqual(otherGoodTimes(response.plans[1]).map((o) => o.start), ["13:00"]);
  assert.deepEqual(suggestedQuestions(sample, response.plans), ["Can Papa still go at 8?", "What's the cleanest hour?"]);
  assert.deepEqual(categoryRuns(response.timeline).map((r) => r.span), [1, 3, 2, 2]);
  assert.equal(nextId("p", sample.people), "p4");
});

test("plain-words results fill the form", async () => {
  const { fromParsed } = await import("../src/lib/request.js");
  const filled = fromParsed({
    people: [{ id: "p1", name: "Papa", type: "asthma_heart" }],
    plans: [{ id: "a1", activity: "Walk", kind: "exercise", usual_start: "07:00", duration_min: 45, people: ["p1"], window: { earliest: "06:00", latest: "20:00" } }],
  });
  assert.equal(filled.plans[0].note, "");
  assert.deepEqual(validate({ ...form, people: filled.people, plans: filled.plans }, dayBefore), {});
});

test("before and after bars use the same categories as the backend", async () => {
  const { airCategory, airColor, dropPercent } = await import("../src/lib/summary.js");
  assert.equal(airCategory(41), "Satisfactory");
  assert.equal(airCategory(91), "Poor");
  assert.equal(airColor(88), "amber");
  const walk = response.plans.find((p) => p.people.includes("Papa"));
  assert.equal(dropPercent(walk), 55);
  assert.equal(dropPercent({ ...walk, status: "kept" }), null);
});

test("the opening screen uses the backend's saved Delhi forecast", () => {
  const { hourly } = JSON.parse(readFileSync(new URL("../../backend/src/fixtures/delhi_2026-12-18.json", import.meta.url), "utf8"));
  assert.deepEqual(OPENING_HOURS, hourly.pm2_5.filter((_, i) => hourly.time[i].startsWith(OPENING_DATE)));
  assert.equal(Math.round(pmAt(OPENING_HOURS, 7 * 60)), 91);
  assert.equal(Math.round(pmAt(OPENING_HOURS, 15 * 60)), 41);
});

test("the cleanest hour ahead is in the daytime, in the future, and really cleaner", () => {
  const two = [...OPENING_HOURS, ...OPENING_HOURS];
  assert.equal(cleanestAhead(two, 7 * 60).minutes, 15 * 60);
  assert.equal(cleanestAhead(two, 7 * 60).tomorrow, false);
  assert.deepEqual([cleanestAhead(two, 18 * 60).minutes, cleanestAhead(two, 18 * 60).tomorrow], [39 * 60, true]);
  assert.equal(cleanestAhead(two, 15 * 60), null);
  assert.equal(pmAt([null, null], 30), null);
});

test("the station note says where the check came from and how much it applies", async () => {
  const { stationNote } = await import("../src/lib/station.js");
  const st = { name: "ITO, Delhi - CPCB", provider: "CPCB", distance_km: 3.4, pm2_5: 140, model_pm2_5: 100, ratio: 1.4, measured_local: "09:00", applies_to_plan_day: true };
  assert.match(stationNote(st), /^Checked against the monitoring station ITO, Delhi - CPCB, 3.4 km away: 140 µg\/m³ at 9\sAM, when the model said 100\. The next few hours/);
  assert.match(stationNote({ ...st, name: "Anand Vihar", applies_to_plan_day: false }), /Anand Vihar \(CPCB\).*only nudges tomorrow/);
  assert.match(stationNote({ ...st, pm2_5: 49, ratio: 1 }), /We keep the higher forecast, to be safe\.$/);
  assert.equal(stationNote(null), "");
});

test("smog avoided adds up exposure (PM2.5 × hours) for moved plans", async () => {
  const { smogAvoided, smogAvoidedLine } = await import("../src/lib/summary.js");
  const plans = [
    { status: "moved", original_avg_pm2_5: 91, avg_pm2_5: 41, suggested_start: "15:00", suggested_end: "15:45", people: ["Papa"] },
    { status: "moved", original_avg_pm2_5: 88, avg_pm2_5: 42, suggested_start: "15:00", suggested_end: "16:30", people: ["Aarav"] },
    { status: "kept", original_avg_pm2_5: 88, avg_pm2_5: 88, suggested_start: "09:00", suggested_end: "09:40", people: ["Meera"] },
  ];
  const s = smogAvoided(plans);
  assert.equal(s.before, Math.round(91 * 0.75 + 88 * 1.5));
  assert.equal(s.after, Math.round(41 * 0.75 + 42 * 1.5));
  assert.equal(s.people.length, 2);
  assert.equal(smogAvoidedLine(s), "Papa breathes 55% less smog, Aarav 52% less, during the moved plans.");
  assert.equal(smogAvoidedLine(smogAvoided([{ ...plans[0], people: ["Me"] }])), "You breathe 55% less smog during the moved plans.");
  assert.equal(smogAvoided([plans[2]]), null);
});

test("the limit line uses the backend's limits and the most sensitive person going", () => {
  const python = readFileSync(new URL("../../backend/src/rules.py", import.meta.url), "utf8");
  for (const [type, limit] of Object.entries(LIMITS)) assert.match(python, new RegExp(`"${type}":.*"limit": ${limit}\\}`));
  assert.deepEqual(strictestLimit(sample, response.plans), { name: "Papa's", limit: 60 });
  assert.deepEqual(strictestLimit(sample, [response.plans[2]]), { name: "Meera's", limit: 120 });
});

test("the cleanest stretch is right", () => {
  assert.deepEqual(cleanestStretch(response.timeline), { start: "12:00", end: "18:00" });
});

test("dropdown options always include the plan's own time and length", () => {
  assert.equal(formatDuration(90), "1 h 30 min");
  assert.equal(formatDuration(60), "1 h");
  assert.equal(formatDuration(45), "45 min");
  assert.equal(durationOptions(90).filter((o) => o.value === 90).length, 1);
  assert.deepEqual(durationOptions(35).map((o) => o.value).slice(3, 6), [30, 35, 40]);
  assert.equal(timeOptions("06:30").length, 96);
  const odd = timeOptions("08:40").map((o) => o.value);
  assert.equal(odd[odd.indexOf("08:40") - 1], "08:30");
});

test("the headline only says cleaner air when the number really went down", async () => {
  const { summarise } = await import("../src/lib/summary.js");
  const fitted = { id: "x", status: "moved", original_avg_pm2_5: 41, avg_pm2_5: 74, people: ["Aarav"] };
  assert.equal(summarise([fitted]), "1 plan moved to fit the day");
  const masked = { id: "y", status: "kept", original_avg_pm2_5: 102, avg_pm2_5: 102, mask_advised: true, people: ["Meera"] };
  assert.equal(summarise([masked]), "Wear an N95 for 1 other plan");
});

test("Hindi times match the spoken briefing", async () => {
  const { timeHi } = await import("../src/lib/i18n.js");
  assert.equal(timeHi("07:00"), "सुबह 7 बजे");
  assert.equal(timeHi("15:30"), "दोपहर साढ़े 3 बजे");
  assert.equal(timeHi("18:45"), "शाम पौने 7 बजे");
});

test("the Hindi headline names the plan's day, not today", async () => {
  const { summaryHi } = await import("../src/lib/i18n.js");
  const line = summaryHi([{ id: "a1", status: "moved" }], "2026-12-20");
  assert.match(line, /^रविवार की योजना/);
  assert.doesNotMatch(line, /आज/);
});

const sized = (p) => ({ suggested_start: "15:00", suggested_end: "15:45", ...p });

test("the results headline names who gets cleaner air, and the line below keeps the warnings", async () => {
  const { alsoLine, headline } = await import("../src/lib/i18n.js");
  assert.equal(headline(response.plans, "2026-12-19", "en"), "55% less smog for Papa, 52% less for Aarav");
  const walk = sized({ id: "a", activity: "Morning walk", status: "moved", original_avg_pm2_5: 106, avg_pm2_5: 59, people: ["Papa"] });
  const cricket = sized({ id: "b", activity: "Cricket", status: "indoor_swap", original_avg_pm2_5: 104, avg_pm2_5: 62, people: ["Aarav"] });
  const ride = sized({ id: "c", activity: "Bike ride to office", status: "mask", mask_advised: true, original_avg_pm2_5: 109, avg_pm2_5: 109, people: ["Me"] });
  const day = [walk, cricket, ride];
  assert.equal(headline(day, "2026-12-20", "en"), "44% less smog on Papa's morning walk");
  assert.equal(alsoLine(day, "en"), "Do cricket indoors. Wear an N95 for bike ride to office.");
  assert.equal(headline(day, "2026-12-20", "hi"), "पापा के लिए 44% कम धुआँ");
  assert.equal(alsoLine(day, "hi"), "घर के अंदर: क्रिकेट। N95 पहनिए: बाइक से ऑफ़िस जाना।");
  // Nothing got cleaner: the headline carries the warnings itself.
  assert.equal(headline([cricket, ride], "2026-12-20", "en"), "1 plan better indoors. 1 trip needs an N95");
  assert.equal(alsoLine([cricket, ride], "en"), "");
  // A move to dirtier air around school is never sold as cleaner.
  assert.doesNotMatch(headline([{ ...walk, original_avg_pm2_5: 41, avg_pm2_5: 74 }], "2026-12-20", "en"), /less smog/);
});

test("the Hindi page translates common words and leaves the rest as typed", async () => {
  const { activityHi, lineHi, nameHi, t, timeHiShort } = await import("../src/lib/i18n.js");
  assert.equal(activityHi("Morning walk"), "सैर");
  assert.equal(activityHi("Walk to school"), "Walk to school");
  assert.equal(nameHi("Papa"), "पापा");
  assert.equal(nameHi("Aarav"), "Aarav");
  assert.equal(timeHiShort("06:30"), "सुबह 6:30");
  assert.equal(timeHiShort("24:00"), "रात 12 बजे");
  assert.equal(lineHi({ activity: "Morning walk", people: ["Papa"], line_hi: "Papa, Morning walk सुबह 7 बजे ही रखिए।" }), "पापा, सैर सुबह 7 बजे ही रखिए।");
  const keys = (o) => Object.keys(o).filter((k) => k !== "disclaimer").sort();
  for (const part of [(x) => x, (x) => x.chart, (x) => x.chat, (x) => x.status]) assert.deepEqual(keys(part(t("hi"))), keys(part(t("en"))));
});

test("the widget points at the cleanest daylight hour left, and never calls bad air good", async () => {
  const { verdictFor, widgetDay } = await import("../src/lib/airWidget.js");
  const demo = widgetDay(OPENING_HOURS, 0, 7 * 60);
  assert.deepEqual([demo.best, demo.fits, demo.tomorrow, demo.start], [15 * 60, true, false, 7 * 60]);
  const night = widgetDay([...OPENING_HOURS, ...OPENING_HOURS], 21 * 60, 21 * 60 + 20); // 9:20 PM: the best hour is tomorrow's 3 PM
  assert.deepEqual([night.from + night.best, night.tomorrow, night.start, night.pm.length], [39 * 60, true, 20, 25]);
  const bad = widgetDay(OPENING_HOURS.map((v) => v + 60), 0, 0);
  assert.equal(bad.fits, false);
  assert.equal(verdictFor(101, true, false), "Stay in, or wear an N95");
  assert.equal(verdictFor(62, true, false), "Cleanest hour, still smoggy");
  assert.equal(verdictFor(60, false, false), "Good for children and elders");
  // An adult's limit is 120, and above 90 everyone outdoors wears an N95.
  assert.equal(verdictFor(80, false, false), "Better to wait");
  assert.equal(verdictFor(80, false, false, 120), "Okay for adults");
  assert.equal(verdictFor(95, false, false, 120), "Go with an N95");
  assert.equal(verdictFor(130, false, false, 120), "Stay in");
  assert.equal(widgetDay(OPENING_HOURS.map(() => null), 0, 0), null);
});

test("the widget uses the backend's two limits", async () => {
  const { ADULT_LIMIT, LIMIT, MASK } = await import("../src/lib/pixels.js");
  assert.deepEqual([LIMIT, ADULT_LIMIT], [LIMITS.child, LIMITS.healthy_adult]);
  assert.equal(LIMITS.elder, LIMIT);
  assert.equal(LIMITS.asthma_heart, LIMIT);
  assert.match(readFileSync(new URL("../../backend/src/rules.py", import.meta.url), "utf8"), new RegExp(`MASK_ABOVE = ${MASK}\\b`));
});

test("words on the sky stay readable at every hour", async () => {
  const { skyLight } = await import("../src/lib/skyLight.js");
  const { mix3 } = await import("../src/lib/pixels.js");
  const lum = (c) => c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (let m = 0; m < 1440; m += 5) {
    const l = skyLight(m);
    const ink = lum([1, 3, 5].map((i) => parseInt(l.ink.slice(i, i + 2), 16)));
    const back = lum(mix3(l.top, l.low, 0.35));
    const ratio = (Math.max(ink, back) + 0.05) / (Math.min(ink, back) + 0.05);
    assert.ok(ratio >= 3.5, `${m} min: ${ratio.toFixed(1)}`);
  }
});

test("the distance walked ignores rough readings and standing still", async () => {
  const { addFix, along, metres, pace } = await import("../src/lib/track.js");
  let t = { last: null, distance: 0 };
  for (const [m, accuracy] of [[0, 5], [2, 5], [30, 5], [500, 90], [60, 5]]) t = addFix(t, { lat: 28.6 + m / 111320, lon: 77.2, accuracy });
  assert.ok(Math.abs(t.distance - 60) < 1, String(t.distance));
  assert.equal(pace(1000, 450), "7:30");
  assert.equal(pace(10, 5), "–");
  const line = [[77.2, 28.6], [77.2, 28.61]];
  assert.ok(Math.abs(metres(line[0], along(line, 400)) - 400) < 1);
  assert.deepEqual(along(line, 99999), line[1]);
});

test("the morning email uses a real name in place of Me, and spots a bad address", async () => {
  const { emailRequest, listNames, looksLikeEmail } = await import("../src/lib/family.js");
  const sent = emailRequest({ ...sample, people: [{ id: "p1", name: "Me", type: "healthy_adult" }, { id: "p2", name: "Papa", type: "elder" }] }, " Meera ");
  assert.deepEqual(sent.people.map((p) => p.name), ["Meera", "Papa"]);
  assert.equal(listNames(["Papa", "Aarav", "Meera"]), "Papa, Aarav and Meera");
  assert.deepEqual(["papa@example.com", "papa@", "a b@c.com", "x@y"].map(looksLikeEmail), [true, false, false, false]);
});

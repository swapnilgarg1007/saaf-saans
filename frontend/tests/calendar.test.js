import { test } from "node:test";
import assert from "node:assert/strict";
import { planToIcs } from "../src/lib/calendar.js";

test("a moved plan becomes a calendar event at the new time with a reminder", () => {
  const ics = planToIcs({ id: "a2", activity: "Morning walk", people: ["Papa"], suggested_start: "15:00", suggested_end: "15:45", reason: "Move it, cleaner; really." }, "2026-12-20", "Delhi");
  assert.match(ics, /DTSTART:20261220T150000/);
  assert.match(ics, /DTEND:20261220T154500/);
  assert.match(ics, /SUMMARY:Morning walk \(Papa\)/);
  assert.match(ics, /cleaner\\; really/);
  assert.match(ics, /TRIGGER:-PT15M/);
});

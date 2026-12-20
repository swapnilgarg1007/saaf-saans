import assert from "node:assert/strict";
import test from "node:test";
import { addFix, along, metres, pace } from "../src/lib/track.js";
import { walkFor } from "../src/lib/walks.js";

const people = [{ id: "p1", name: "Papa", type: "asthma_heart" }, { id: "p2", name: "Me", type: "healthy_adult" }];
const make = (...plans) => [
  { people, plans: plans.map(([activity, who, extra], i) => ({ id: `a${i}`, activity, kind: "exercise", duration_min: 45, people: [who], ...extra })) },
  { plans: plans.map(([, , extra], i) => ({ id: `a${i}`, status: extra?.status || "moved", suggested_start: "15:00", error: extra?.error })) },
];

test("a walk in the plan gets a map with its own time, length and pace", () => {
  const walk = walkFor(...make(["Cricket", "p2"], ["Morning walk", "p1"]));
  assert.deepEqual([walk.mode, walk.who, walk.minutes, walk.slow, walk.start, walk.indoors], ["walk", "Papa", 45, true, "15:00", false]);
  const jog = walkFor(...make(["Evening jog", "p2", { duration_min: 20 }]));
  assert.deepEqual([jog.mode, jog.who, jog.minutes, jog.slow], ["jog", "you", 15, false]);
});

test("no map without a walk, for a commute, or for a plan that failed", () => {
  assert.equal(walkFor(...make(["Cricket", "p2"])), null);
  assert.equal(walkFor(...make(["Walk to school", "p2", { kind: "commute" }])), null);
  assert.equal(walkFor(...make(["Morning walk", "p1", { error: "passed" }])), null);
});

test("a walk that can go outside comes before one that can't", () => {
  assert.equal(walkFor(...make(["Morning walk", "p1", { status: "indoor_swap" }], ["Run", "p2"])).mode, "jog");
  assert.equal(walkFor(...make(["Morning walk", "p1", { status: "indoor_swap" }])).indoors, true);
});

test("distance ignores rough GPS readings and standing still", () => {
  let t = { last: null, distance: 0 };
  for (const [m, accuracy] of [[0, 5], [2, 5], [30, 5], [500, 90], [60, 5]]) t = addFix(t, { lat: 28.6 + m / 111320, lon: 77.2, accuracy });
  assert.ok(Math.abs(t.distance - 60) < 1 && t.trail.length === 3);
  assert.equal(pace(1000, 450), "7:30");
  const line = [[77.2, 28.6], [77.2, 28.61]];
  assert.ok(Math.abs(metres(line[0], along(line, 300)) - 300) < 1);
});

test("when the plan is indoors, a short walk is offered only if the card names a time", () => {
  const [request, result] = make(["Morning walk", "p1", { status: "indoor_swap" }]);
  assert.equal(walkFor(request, result).must, false);
  result.plans[0].if_must = { start: "14:00" };
  const walk = walkFor(request, result);
  assert.deepEqual([walk.must, walk.start], [true, "14:00"]);
});

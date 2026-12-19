import { test } from "node:test";
import assert from "node:assert/strict";
import { kmBetween, placeLabel, searchPlaces } from "../src/lib/geocode.js";

test("place search keeps Indian matches, rounds to ~10 m and drops duplicates", async () => {
  globalThis.fetch = async (url) => {
    assert.match(String(url), /countryCode=IN/);
    return { ok: true, json: async () => ({ results: [
      { name: "Dwarka", latitude: 28.59214, longitude: 77.04601, admin1: "Delhi", admin2: "South West Delhi" },
      { name: "Dwarka", latitude: 28.59214, longitude: 77.04601, admin1: "Delhi", admin2: "South West Delhi" },
      { name: "Elsewhere", latitude: 51.5, longitude: -0.1 },
    ] }) };
  };
  const out = await searchPlaces("Dwarka");
  assert.equal(out.length, 1);
  assert.deepEqual(out[0], { name: "Dwarka", detail: "South West Delhi, Delhi", lat: 28.5921, lon: 77.046 });
  assert.equal(placeLabel(out[0]), "Dwarka, South West Delhi");
  assert.deepEqual(await searchPlaces("D"), []);
});

test("distance between two Delhi spots", () => {
  assert.ok(Math.abs(kmBetween({ lat: 28.61, lon: 77.21 }, { lat: 28.5921, lon: 77.046 }) - 16.2) < 0.5);
});

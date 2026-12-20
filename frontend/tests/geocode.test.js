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

test("a neighbourhood Open-Meteo doesn't know is found on OpenStreetMap", async () => {
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (String(url).includes("open-meteo")) return { ok: true, json: async () => ({}) };
    assert.match(String(url), /countrycodes=in/);
    return { ok: true, json: async () => ([
      { name: "Main Govindpuram Road", lat: "28.6830707", lon: "77.4869012",
        address: { road: "Main Govindpuram Road", city: "Ghaziabad", state: "Uttar Pradesh" } },
      { name: "D-489 Govindpuram", lat: "28.6875111", lon: "77.488264", category: "building", addresstype: "building",
        address: { building: "D-489 Govindpuram", city: "Ghaziabad", state: "Uttar Pradesh" } },
      { name: "Govindpuram", lat: "28.69", lon: "77.49",
        address: { suburb: "Govindpuram", city: "Ghaziabad", state: "Uttar Pradesh" } },
    ]) };
  };
  const out = await searchPlaces("govindpuram");
  assert.equal(urls.length, 2);
  assert.deepEqual(out[0], { name: "Main Govindpuram Road", detail: "Ghaziabad, Uttar Pradesh", lat: 28.6831, lon: 77.4869 });
  assert.ok(out.some((p) => p.name === "Govindpuram" && p.detail === "Ghaziabad, Uttar Pradesh"));
  assert.ok(!out.some((p) => p.name.startsWith("D-489")), "single houses are left out");
  assert.equal(placeLabel(out[0]), "Main Govindpuram Road, Ghaziabad");
  // The same search again comes from the cache, so OpenStreetMap isn't asked twice.
  await searchPlaces("Govindpuram");
  assert.equal(urls.length, 3);
});

test("OpenStreetMap being down just means no results", async () => {
  globalThis.fetch = async (url) => {
    if (String(url).includes("open-meteo")) return { ok: true, json: async () => ({ results: [] }) };
    throw new Error("network");
  };
  assert.deepEqual(await searchPlaces("nowhereville"), []);
});

test("a slow OpenStreetMap gives up instead of searching for ever", async () => {
  globalThis.fetch = (url, opts) => {
    if (String(url).includes("open-meteo")) return Promise.resolve({ ok: true, json: async () => ({}) });
    return new Promise((_, reject) => opts.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  };
  const started = Date.now();
  assert.deepEqual(await searchPlaces("slowplace"), []);
  assert.ok(Date.now() - started < 7000);
});

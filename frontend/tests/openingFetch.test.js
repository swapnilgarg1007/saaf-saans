import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchHours } from "../src/lib/openingDay.js";
import { istDate } from "../src/lib/time.js";

function reply(firstDay) {
  const time = [];
  const pm2_5 = [];
  const d0 = new Date(`${firstDay}T00:00:00Z`);
  for (let h = 0; h < 96; h++) {
    const d = new Date(d0.getTime() + h * 3600e3);
    time.push(`${d.toISOString().slice(0, 13)}:00`);
    pm2_5.push(h);
  }
  return { ok: true, json: async () => ({ hourly: { time, pm2_5 } }) };
}

test("the opening forecast starts at today's midnight even when the API starts a day earlier", async () => {
  const today = istDate(0);
  const yesterday = new Date(new Date(`${today}T00:00:00Z`).getTime() - 86400e3).toISOString().slice(0, 10);
  globalThis.fetch = async () => reply(yesterday);
  const hours = await fetchHours({ lat: 28.54, lon: 77.39 });
  assert.equal(hours.length, 48);
  assert.equal(hours[0], 24);
  globalThis.fetch = async () => reply(today);
  assert.equal((await fetchHours({ lat: 28.54, lon: 77.39 }))[0], 0);
});

test("a forecast with no hour for today is rejected", async () => {
  globalThis.fetch = async () => reply("2020-01-01");
  await assert.rejects(fetchHours({ lat: 28.54, lon: 77.39 }));
});

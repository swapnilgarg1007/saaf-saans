import assert from "node:assert/strict";
import test from "node:test";
import { audioEvent, crc32, decodeMessage, encodeMessage, toPcm16 } from "../src/lib/eventstream.js";

test("crc32 matches the standard check value", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

test("an audio event round-trips with Transcribe's headers", () => {
  const pcm = new Uint8Array([1, 2, 3, 4]);
  const { headers, payload } = decodeMessage(audioEvent(pcm));
  assert.deepEqual(headers, { ":content-type": "application/octet-stream", ":event-type": "AudioEvent", ":message-type": "event" });
  assert.deepEqual([...payload], [1, 2, 3, 4]);
  assert.equal(decodeMessage(audioEvent()).payload.length, 0);
});

test("Hindi transcript payloads decode, and corrupted frames are refused", () => {
  const body = new TextEncoder().encode(JSON.stringify({ text: "पापा" }));
  const frame = encodeMessage({ ":event-type": "TranscriptEvent", ":message-type": "event" }, body);
  assert.equal(JSON.parse(new TextDecoder().decode(decodeMessage(frame).payload)).text, "पापा");
  frame[frame.length - 5] ^= 1;
  assert.throws(() => decodeMessage(frame), /checksum/);
});

test("48 kHz float audio becomes 16 kHz 16-bit PCM", () => {
  const pcm = toPcm16(new Float32Array(4800).fill(0.5), 48000);
  assert.equal(pcm.length, 3200);
  assert.equal(new DataView(pcm.buffer).getInt16(0, true), 16383);
});

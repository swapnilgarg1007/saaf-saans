// AWS event-stream framing, the binary message format Amazon Transcribe uses over WebSocket.
// Message: total length (4) | headers length (4) | prelude CRC (4) | headers | payload | message CRC (4).
// Headers here are always strings (type 7): name length (1) | name | 7 | value length (2) | value.

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes, start = 0, end = bytes.length) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder();

export function encodeMessage(headers, payload = new Uint8Array(0)) {
  const parts = Object.entries(headers).map(([name, value]) => [utf8.encode(name), utf8.encode(value)]);
  const headersLength = parts.reduce((n, [k, v]) => n + 1 + k.length + 1 + 2 + v.length, 0);
  const total = 12 + headersLength + payload.length + 4;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, total);
  view.setUint32(4, headersLength);
  view.setUint32(8, crc32(out, 0, 8));
  let at = 12;
  for (const [k, v] of parts) {
    out[at++] = k.length;
    out.set(k, at);
    at += k.length;
    out[at++] = 7;
    view.setUint16(at, v.length);
    at += 2;
    out.set(v, at);
    at += v.length;
  }
  out.set(payload, at);
  view.setUint32(total - 4, crc32(out, 0, total - 4));
  return out;
}

/** One chunk of 16-bit PCM audio, or an empty chunk to say the audio has ended. */
export function audioEvent(pcm = new Uint8Array(0)) {
  return encodeMessage(
    { ":content-type": "application/octet-stream", ":event-type": "AudioEvent", ":message-type": "event" },
    pcm,
  );
}

export function decodeMessage(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const total = view.getUint32(0);
  const headersLength = view.getUint32(4);
  if (total !== bytes.length) throw new Error("Bad event-stream length");
  if (view.getUint32(8) !== crc32(bytes, 0, 8)) throw new Error("Bad event-stream prelude");
  if (view.getUint32(total - 4) !== crc32(bytes, 0, total - 4)) throw new Error("Bad event-stream checksum");
  const headers = {};
  let at = 12;
  const end = 12 + headersLength;
  while (at < end) {
    const nameLength = bytes[at++];
    const name = fromUtf8.decode(bytes.subarray(at, at + nameLength));
    at += nameLength;
    const type = bytes[at++];
    if (type !== 7) throw new Error(`Unsupported header type ${type}`);
    const valueLength = view.getUint16(at);
    at += 2;
    headers[name] = fromUtf8.decode(bytes.subarray(at, at + valueLength));
    at += valueLength;
  }
  return { headers, payload: bytes.subarray(end, total - 4) };
}

/** Float32 samples at any rate -> 16-bit little-endian PCM at `rate`. */
export function toPcm16(samples, inputRate, rate = 16000) {
  const ratio = inputRate / rate;
  const length = Math.floor(samples.length / ratio);
  const out = new DataView(new ArrayBuffer(length * 2));
  for (let i = 0; i < length; i++) {
    // Average the input samples that fall into this output sample (a simple low-pass).
    const from = Math.floor(i * ratio);
    const to = Math.min(samples.length, Math.floor((i + 1) * ratio)) || from + 1;
    let sum = 0;
    for (let j = from; j < to; j++) sum += samples[j];
    const s = Math.max(-1, Math.min(1, sum / Math.max(1, to - from)));
    out.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(out.buffer);
}

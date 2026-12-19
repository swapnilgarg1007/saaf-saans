import { audioEvent, decodeMessage, toPcm16 } from "./eventstream.js";

// Collects microphone samples off the main thread and posts them in small batches.
const WORKLET = `
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      this.buf.push(new Float32Array(ch));
      this.n += ch.length;
      if (this.n >= sampleRate / 10) {           // about 100 ms of audio
        const out = new Float32Array(this.n);
        let at = 0;
        for (const b of this.buf) { out.set(b, at); at += b.length; }
        let peak = 0;
        for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
        this.port.postMessage({ samples: out, peak }, [out.buffer]);
        this.buf = []; this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor("tap", Tap);
`;

export function micSupported() {
  return Boolean(
    typeof window !== "undefined" &&
      navigator.mediaDevices?.getUserMedia &&
      window.AudioContext &&
      window.AudioWorkletNode &&
      window.WebSocket,
  );
}

/** Call this straight from the tap. Phones keep audio asleep if it starts later, after a wait. */
export function wakeAudio() {
  try {
    const ctx = new AudioContext();
    ctx.resume?.().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

const CONNECT_MS = 6000;

/** Some campus and office networks block Transcribe's port. The browser's own speech recognition is the way round. */
function browserListening({ onText, onError, onEnd }) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return null;
  const ear = new Recognition();
  let final = "";
  ear.lang = "en-IN";
  ear.continuous = true;
  ear.interimResults = true;
  ear.onresult = (e) => {
    let partial = "";
    final = "";
    for (const r of e.results) {
      if (r.isFinal) final = `${final} ${r[0].transcript}`.trim();
      else partial += r[0].transcript;
    }
    onText?.({ final, partial, language: "" });
  };
  ear.onerror = (e) => e.error !== "aborted" && onError?.(e.error === "no-speech" ? "We didn't hear anything. Tap Speak and try again." : "Couldn't start voice input. Please type instead.");
  ear.onend = () => onEnd?.(final);
  try {
    ear.start();
  } catch {
    return null;
  }
  return { stop: () => ear.stop() };
}

/**
 * Stream the microphone to Amazon Transcribe and report text as it arrives.
 * onText({ final, partial, language }): final is everything settled so far, partial is the words still
 * changing, and language is what Transcribe identified ("en-IN" or "hi-IN"), once it knows.
 * Returns { stop() } — stop() ends the audio and lets Transcribe send its last words.
 */
export async function startListening({ url, sampleRate = 16000, maxSeconds = 60, audio = null, onText, onLevel, onError, onEnd }) {
  let finished = false;
  let finalText = "";
  let language = "";
  let stream;
  let ctx = audio;
  let ws;
  let timer;

  const cleanup = () => {
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close().catch(() => {});
  };
  const finish = (error) => {
    if (finished) return;
    finished = true;
    cleanup();
    try {
      if (ws && ws.readyState <= 1) ws.close();
    } catch {
      /* already closed */
    }
    if (error) onError?.(error);
    onEnd?.(finalText);
  };

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (e) {
    const denied = e?.name === "NotAllowedError" || e?.name === "SecurityError";
    finish(denied ? "Allow the microphone in your browser to speak, or type instead." : "No microphone found. Please type instead.");
    return { stop() {} };
  }

  ws = new WebSocket(url);
  ws.binaryType = "arraybuffer";
  const opened = new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("socket"));
    setTimeout(() => reject(new Error("slow")), CONNECT_MS);
  });
  opened.catch(() => {}); // handled below, once the microphone is ready

  ws.onmessage = (event) => {
    let msg;
    try {
      msg = decodeMessage(event.data);
    } catch {
      return;
    }
    const body = new TextDecoder().decode(msg.payload);
    if (msg.headers[":message-type"] === "exception") {
      let detail = "";
      try {
        detail = JSON.parse(body).Message || "";
      } catch {
        detail = body;
      }
      console.warn("Transcribe:", msg.headers[":exception-type"], detail);
      finish("Voice input stopped. Please try again, or type instead.");
      return;
    }
    if (msg.headers[":event-type"] !== "TranscriptEvent") return;
    let partial = "";
    for (const r of JSON.parse(body)?.Transcript?.Results || []) {
      const words = r.Alternatives?.[0]?.Transcript || "";
      if (r.LanguageCode) language = r.LanguageCode;
      if (r.IsPartial) partial = words;
      else if (words) finalText = `${finalText} ${words}`.trim();
    }
    onText?.({ final: finalText, partial, language });
  };
  try {
    ctx ||= new AudioContext();
    if (ctx.state === "suspended") await Promise.race([ctx.resume(), opened.then(() => new Promise((go) => setTimeout(go, 1000)))]);
    const workletUrl = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    await ctx.audioWorklet.addModule(workletUrl);
    URL.revokeObjectURL(workletUrl);
    await opened;
    if (ws.readyState !== 1) throw new Error("closed");
    ws.onclose = () => finish();
  } catch {
    cleanup();
    ws.onclose = null;
    ws.onerror = null;
    ws.close();
    const other = browserListening({ onText, onError, onEnd });
    if (other) return other;
    finish("Couldn't start voice input. Check your connection, or type instead.");
    return { stop() {} };
  }

  const source = ctx.createMediaStreamSource(stream);
  const tap = new AudioWorkletNode(ctx, "tap");
  tap.port.onmessage = ({ data }) => {
    onLevel?.(data.peak);
    if (ws.readyState === 1) ws.send(audioEvent(toPcm16(data.samples, ctx.sampleRate, sampleRate)));
  };
  source.connect(tap);

  const stop = () => {
    if (finished) return;
    cleanup(); // the microphone turns off straight away
    if (ws.readyState === 1) {
      ws.send(audioEvent()); // empty chunk: no more audio, send the last words
      setTimeout(() => finish(), 4000); // don't wait for ever if the server doesn't close
    } else {
      finish();
    }
  };
  timer = setTimeout(stop, maxSeconds * 1000);
  return { stop };
}

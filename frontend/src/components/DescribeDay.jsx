import { useEffect, useRef, useState } from "react";
import { IS_MOCK, listenUrl, parseDay } from "../api.js";
import { micSupported, startListening } from "../lib/mic.js";
import { EXAMPLE_TEXT } from "../lib/request.js";
import { MicIcon } from "./icons.jsx";

const MAX = 1000;
const LANGUAGE_NAMES = { "en-IN": "English", "hi-IN": "Hindi" };

/** In mock mode, pretend to hear the example, word by word, like Transcribe's live results. */
function mockListening({ onText, onEnd }) {
  const words = EXAMPLE_TEXT.split(" ");
  let i = 0;
  const id = setInterval(() => {
    i += 1;
    const done = i >= words.length;
    onText({
      final: done ? words.join(" ") : words.slice(0, Math.max(0, i - 3)).join(" "),
      partial: done ? "" : words.slice(Math.max(0, i - 3), i).join(" "),
      language: i > 5 ? "en-IN" : "",
    });
    if (done) {
      clearInterval(id);
      onEnd(words.join(" "));
    }
  }, 180);
  return { stop: () => clearInterval(id) };
}

/** Plain words (typed or spoken) -> the form below. The family still checks the form before planning. */
export default function DescribeDay({ onFill, onPlan, disabled }) {
  const [text, setText] = useState("");
  const [state, setState] = useState({ busy: false, error: "", warnings: [], filled: "" });
  const [mic, setMic] = useState({ on: false, starting: false, level: 0, left: 0, language: "" });
  const listener = useRef(null);
  const before = useRef("");
  const canSpeak = IS_MOCK || micSupported();

  useEffect(() => () => listener.current?.stop(), []);
  useEffect(() => {
    if (!mic.on) return undefined;
    const id = setInterval(() => setMic((m) => ({ ...m, left: Math.max(0, m.left - 1) })), 1000);
    return () => clearInterval(id);
  }, [mic.on]);

  const clearState = () => setState({ busy: false, error: "", warnings: [], filled: "" });

  const startMic = async () => {
    clearState();
    setMic({ on: false, starting: true, level: 0, left: 60, language: "" });
    before.current = text.trim() ? `${text.trim()} ` : "";
    const show = ({ final, partial, language }) => {
      setText(`${before.current}${[final, partial].filter(Boolean).join(" ")}`.slice(0, MAX));
      if (language) setMic((m) => (m.language === language ? m : { ...m, language }));
    };
    const end = () => {
      listener.current = null;
      setMic({ on: false, starting: false, level: 0, left: 0, language: "" });
    };
    try {
      const info = await listenUrl();
      const handlers = {
        onText: show,
        onLevel: (level) => setMic((m) => ({ ...m, level })),
        onError: (error) => setState({ busy: false, error, warnings: [], filled: "" }),
        onEnd: end,
      };
      listener.current = IS_MOCK
        ? mockListening(handlers)
        : await startListening({ url: info.url, sampleRate: info.sample_rate, maxSeconds: info.max_seconds, ...handlers });
      setMic((m) => (m.starting ? { ...m, on: Boolean(listener.current), starting: false, left: info.max_seconds } : m));
    } catch (e) {
      end();
      setState({ busy: false, error: e.message, warnings: [], filled: "" });
    }
  };

  const stopMic = () => {
    listener.current?.stop();
    if (IS_MOCK) {
      listener.current = null;
      setMic({ on: false, starting: false, level: 0, left: 0, language: "" });
    }
  };

  const fill = async () => {
    if (mic.on) stopMic();
    const value = text.trim();
    if (!value) {
      setState({
        busy: false,
        error: canSpeak
          ? "Type or say your family's day first, or tap Try Meera's day to see an example."
          : "Type your family's day first, or tap Try Meera's day to see an example.",
        warnings: [],
        filled: "",
      });
      return;
    }
    setState({ busy: true, error: "", warnings: [], filled: "" });
    try {
      const parsed = await parseDay(value);
      if (!parsed.plans?.length) {
        setState({ busy: false, error: parsed.warnings?.[0] || "No outdoor plans found in that text.", warnings: [], filled: "" });
        return;
      }
      onFill(parsed);
      const people = parsed.people.length;
      const plans = parsed.plans.length;
      setState({
        busy: false,
        error: "",
        warnings: parsed.warnings || [],
        filled: `Filled in ${people} ${people === 1 ? "person" : "people"} and ${plans} ${plans === 1 ? "plan" : "plans"}. Check them below, or plan the day now.`,
      });
    } catch (e) {
      setState({ busy: false, error: e.message, warnings: [], filled: "" });
    }
  };

  const listening = mic.on || mic.starting;
  const locked = disabled || state.busy;

  return (
    <section className="describe" aria-labelledby="describe-title">
      <div className="describe-head">
        <h2 id="describe-title">Tell us about your family's day</h2>
        <button
          type="button"
          className="button-link"
          disabled={locked || listening}
          onClick={() => {
            setText(EXAMPLE_TEXT);
            clearState();
          }}
        >
          Try Meera's day
        </button>
      </div>
      <label className="sr-only" htmlFor="describe-text">
        Who goes out, when, and anything they have to work around
      </label>
      <textarea
        id="describe-text"
        rows={3}
        maxLength={MAX}
        value={text}
        disabled={locked}
        readOnly={listening}
        className={listening ? "is-listening" : ""}
        placeholder={
          canSpeak
            ? "Type or tap the mic and say who goes out, when, and any health conditions. For example: “Papa has asthma and walks at 7.”"
            : "Type who goes out, when, and any health conditions. For example: “Papa has asthma and walks at 7.”"
        }
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) fill();
        }}
      />
      {canSpeak && (
        <div className="speak-row">
          <button
            type="button"
            className={`button-mic ${listening ? "is-on" : ""}`}
            onClick={listening ? stopMic : startMic}
            disabled={locked || mic.starting}
            aria-pressed={listening}
            style={{ "--level": Math.min(1, mic.level * 4) }}
          >
            <MicIcon />
            {mic.starting ? "Starting…" : mic.on ? "Stop" : "Speak"}
          </button>
          <p className="note speak-note" aria-live="polite">
            {mic.on
              ? `${mic.language ? `Hearing ${LANGUAGE_NAMES[mic.language] || "you"}. ` : "Listening… "}Tap Stop when you're done (${mic.left}s left).`
              : "Speak in English or Hindi. Amazon Transcribe recognises the language and writes it down as you talk."}
          </p>
        </div>
      )}
      <div className="describe-actions">
        <button type="button" className="button-main" onClick={fill} disabled={locked}>
          {state.busy ? "Reading your day…" : "Fill in the form"}
        </button>
        <p className="note">Mention health conditions, ages and fixed times like school or office. You can change anything before planning.</p>
      </div>
      <div role="status" aria-live="polite">
        {state.filled && (
          <div className="filled-row">
            <p className="filled">{state.filled}</p>
            {onPlan && (
              <button type="button" className="button-main" onClick={onPlan} disabled={disabled}>
                Plan my day
              </button>
            )}
          </div>
        )}
        {state.warnings.map((w) => (
          <p key={w} className="note">
            {w}
          </p>
        ))}
      </div>
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
    </section>
  );
}

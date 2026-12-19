import { useEffect, useRef, useState } from "react";
import { speak } from "../api.js";
import { SpeakerIcon } from "./icons.jsx";

const BLOCKED = {
  hi: "आपके ब्राउज़र ने आवाज़ नहीं चलने दी। फिर से दबाइए, या ऊपर लिखा हुआ पढ़िए।",
  en: "Your browser didn't let the sound play. Tap the button again, or read the words above.",
};

const WORDS = {
  en: { loading: "Getting the voice…", stop: "Stop" },
  hi: { loading: "आवाज़ आ रही है…", stop: "रोकिए" },
};

// Only one briefing plays at a time across the page.
let active = null;

/** Plays the plan aloud with Amazon Polly and shows what is being said. */
export default function VoiceButton({ plans, person, lang, date, label, className = "", ui = "en" }) {
  const [state, setState] = useState("idle"); // idle | loading | playing
  const [caption, setCaption] = useState(null); // { text, note }
  const audio = useRef(null);
  const me = useRef({}); // stable identity for "which button is playing"

  const stop = () => {
    audio.current?.pause();
    audio.current = null;
    setState("idle");
    if (active === me.current) active = null;
  };
  me.current.stop = stop;

  useEffect(() => () => audio.current?.pause(), []);
  // A new language means a new script.
  useEffect(() => {
    stop();
    setCaption(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  const play = async () => {
    if (state === "playing") return stop();
    if (active && active !== me.current) active.stop();
    active = me.current;
    setState("loading");
    let res;
    try {
      res = await speak(plans, person, lang, date);
    } catch (e) {
      setCaption({ text: "", note: e.message || "The voice isn't available right now." });
      setState("idle");
      if (active === me.current) active = null;
      return;
    }
    setCaption({ text: res.text, note: res.audio_base64 ? "" : res.error || "" });
    if (!res.audio_base64 || active !== me.current) return setState("idle");
    const a = new Audio(`data:${res.content_type || "audio/mpeg"};base64,${res.audio_base64}`);
    audio.current = a;
    a.onended = () => stop();
    a.onerror = () => {
      setCaption({ text: res.text, note: BLOCKED[lang] });
      stop();
    };
    try {
      await a.play();
      setState("playing");
    } catch {
      // Phones often block sound that doesn't start straight from a tap. Keep the words on screen.
      setCaption({ text: res.text, note: BLOCKED[lang] });
      stop();
    }
  };

  return (
    <div className={`voice ${className}`}>
      <button type="button" className={`button-voice ${state}`} onClick={play} disabled={state === "loading"} aria-pressed={state === "playing"}>
        <SpeakerIcon playing={state === "playing"} />
        {state === "loading" ? WORDS[ui].loading : state === "playing" ? WORDS[ui].stop : label}
      </button>
      {caption && (
        <div className="caption" aria-live="polite">
          {caption.text && <p lang={lang === "hi" ? "hi" : "en"}>{caption.text}</p>}
          {caption.note && <p className="note">{caption.note}</p>}
        </div>
      )}
    </div>
  );
}

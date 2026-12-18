import { useState } from "react";
import { ask } from "../api.js";
import { suggestedQuestions } from "../lib/summary.js";
import { friendlyTimes } from "../lib/time.js";

export default function AskChat({ request, plans }) {
  const [thread, setThread] = useState([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (question) => {
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setText("");
    setThread((t) => [...t, { from: "you", text: q }]);
    try {
      const answer = await ask(request, plans, q);
      setThread((t) => [...t, { from: "app", text: friendlyTimes(answer) }]);
    } catch (e) {
      setThread((t) => [...t, { from: "app", text: e.message, failed: true }]);
      setText(q);
    } finally {
      setBusy(false);
    }
  };

  const asked = new Set(thread.map((m) => m.text));
  const suggestions = suggestedQuestions(request, plans).filter((q) => !asked.has(q));

  return (
    <section className="chat" aria-labelledby="chat-title">
      <h2 id="chat-title">Ask about this plan</h2>
      <div className="thread" role="log" aria-live="polite">
        {thread.map((m, i) => (
          <p key={i} className={`message message-${m.from} ${m.failed ? "error" : ""}`}>
            <span className="sr-only">{m.from === "you" ? "You: " : "Saaf Saans: "}</span>
            {m.text}
          </p>
        ))}
        {busy && <p className="message message-app pending">Checking the forecast…</p>}
      </div>
      {suggestions.length > 0 && (
        <div className="chips">
          {suggestions.map((q) => (
            <button type="button" className="chip" key={q} onClick={() => send(q)} disabled={busy}>
              {q}
            </button>
          ))}
        </div>
      )}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <label className="sr-only" htmlFor="question">
          Your question
        </label>
        <input id="question" value={text} maxLength={300} autoComplete="off" placeholder="Ask about today's plan…" onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="button-main" disabled={busy || !text.trim()}>
          Ask
        </button>
      </form>
    </section>
  );
}

import { useState } from "react";
import { parseDay } from "../api.js";
import { EXAMPLE_TEXT } from "../lib/request.js";

const MAX = 1000;

/** Plain words -> the form below. The family still checks the form before planning. */
export default function DescribeDay({ onFill, onPlan, disabled }) {
  const [text, setText] = useState("");
  const [state, setState] = useState({ busy: false, error: "", warnings: [], filled: "" });

  const fill = async () => {
    const value = text.trim();
    if (!value) {
      setState({ busy: false, error: "Write a sentence or two about tomorrow first.", warnings: [], filled: "" });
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

  return (
    <section className="describe" aria-labelledby="describe-title">
      <div className="describe-head">
        <h2 id="describe-title">Tell us about your family's day</h2>
        <button
          type="button"
          className="button-link"
          disabled={disabled || state.busy}
          onClick={() => {
            setText(EXAMPLE_TEXT);
            setState({ busy: false, error: "", warnings: [], filled: "" });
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
        disabled={disabled || state.busy}
        placeholder="Papa has asthma and walks at 7. Aarav has cricket 6:30 till 8, then school till 2. I cycle to office at 9."
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) fill();
        }}
      />
      <div className="describe-actions">
        <button type="button" className="button-main" onClick={fill} disabled={disabled || state.busy}>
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

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * A short guided tour. It steps through whatever is on screen now (the planner,
 * or a finished plan), highlights each part and explains it in one line.
 */
const STEPS = [
  // Planner
  { sel: ".describe", title: "Describe your day", text: "Type or say your family's day in plain words: who's going, any health conditions, and fixed times like school or office. Tap Speak to talk in English or Hindi, or tap Try Meera's day to see an example." },
  { sel: '[aria-labelledby="step-where"]', title: "Where and when", text: "Pick your city and the day to plan. Saaf Saans reads that day's hourly air-quality forecast." },
  { sel: '[aria-labelledby="step-family"]', title: "Who's going", text: "Mark children, elders and anyone with asthma or a heart condition. Each plan uses the strictest limit of the people going." },
  { sel: ".step-plans", title: "Your plans", text: "Give each plan its usual time and the window it can move in. A note like \u201cschool 8 to 2\u201d keeps those hours free." },
  { sel: ".button-plan", title: "Plan my day", text: "Every plan moves to the cleanest time that still fits your day, with the reason in one line." },
  // Results
  { sel: ".results-head", title: "Your plan at a glance", text: "How many plans moved, and how much cleaner the air is at the new times." },
  { sel: ".listen", title: "Hear the plan", text: "Pick \u0939\u093f\u0902\u0926\u0940 or English and play the plan aloud, for family members who would rather listen than read." },
  { sel: ".share", title: "Send it to the family", text: "Share a link on WhatsApp. It opens on any phone, with no account, and lasts 7 days." },
  { sel: ".timeline", title: "The day's smog", text: "Taller bars mean dirtier air. The arrows show where each plan moved." },
  { sel: ".cards", title: "Each plan", text: "The old and new time, the reason, and the PM2.5 before and after. Play reads one person's plan aloud." },
  { sel: ".chat", title: "Ask about this plan", text: "Ask follow-up questions, like \u201cCan Papa still go at 8?\u201d. Answers come from the same forecast." },
  // Both
  { sel: ".switch", title: "Demo replay", text: "Turn this on to use a saved real Delhi forecast, so you can try the app with the same numbers every time." },
];

const PAD = 8;
const GAP = 14;

function visible(el) {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

export default function Tour({ onClose }) {
  const [steps] = useState(() =>
    STEPS.map((s) => ({ ...s, el: document.querySelector(s.sel) })).filter((s) => s.el && visible(s.el)),
  );
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const [cardH, setCardH] = useState(0);
  const card = useRef(null);
  const step = steps[i];
  const last = i === steps.length - 1;

  const measure = useCallback(() => {
    if (step) setRect(step.el.getBoundingClientRect());
  }, [step]);

  // Bring the step into view, then follow it while the page scrolls or resizes.
  useEffect(() => {
    if (!step) return undefined;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tall = step.el.getBoundingClientRect().height > window.innerHeight * 0.55;
    step.el.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: tall ? "start" : "center" });
    let frame = 0;
    const onMove = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onMove, { passive: true });
    window.addEventListener("resize", onMove);
    const settle = setTimeout(measure, 450);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settle);
      window.removeEventListener("scroll", onMove);
      window.removeEventListener("resize", onMove);
    };
  }, [step, measure]);

  useLayoutEffect(() => {
    if (card.current) setCardH(card.current.offsetHeight);
    card.current?.focus({ preventScroll: true });
  }, [i, rect === null]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") setI((n) => Math.min(n + 1, steps.length - 1));
      if (e.key === "ArrowLeft") setI((n) => Math.max(n - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, steps.length]);

  if (!steps.length) return null;

  // Place the card below the highlight, above it, or pinned to the bottom of the screen.
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(360, vw - 24);
  let top = vh - cardH - 12;
  let left = (vw - width) / 2;
  if (rect) {
    const below = rect.bottom + PAD + GAP;
    const above = rect.top - PAD - GAP - cardH;
    if (below + cardH <= vh - 12) top = below;
    else if (above >= 12) top = above;
    left = Math.min(Math.max(12, rect.left + rect.width / 2 - width / 2), vw - width - 12);
  }

  return (
    <div className="tour" onClick={(e) => e.target === e.currentTarget && onClose()}>
      {rect && (
        <div
          className="tour-spot"
          aria-hidden="true"
          style={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }}
        />
      )}
      <div
        ref={card}
        className="tour-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        tabIndex={-1}
        style={{ top, left, width }}
      >
        <p className="tour-count">
          {i + 1} of {steps.length}
        </p>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-text">{step.text}</p>
        <div className="tour-actions">
          <button type="button" className="button-remove" onClick={onClose}>
            Close tour
          </button>
          <span className="tour-nav">
            {i > 0 && (
              <button type="button" className="button-quiet" onClick={() => setI(i - 1)}>
                Back
              </button>
            )}
            <button type="button" className="button-main" onClick={() => (last ? onClose() : setI(i + 1))}>
              {last ? "Done" : "Next"}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

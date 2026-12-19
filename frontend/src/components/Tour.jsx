import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * A short guided tour. It steps through whatever is on screen now (the planner,
 * or a finished plan), highlights each part and explains it in one line.
 */
const STEPS = [
  // Planner
  { sel: ".describe", title: "Describe your day", text: "Type or say your family's day in plain words: who's going, any health conditions, and fixed times like school or office. Tap Speak to talk in English or Hindi, or tap Try Meera's day to see an example." },
  { sel: ".air", title: "The best time to go out", text: "Slide through the day. The face and the colours follow the PM2.5 forecast, and a small sun marks the hours that are fine. Switch between a child or elder and an adult at the bottom." },
  { sel: '[aria-labelledby="step-where"]', title: "Where and when", text: "Pick your city and the day to plan. Saaf Saans reads that day's hourly air-quality forecast." },
  { sel: '[aria-labelledby="step-family"]', title: "Who's going", text: "Mark children, elders and anyone with asthma or a heart condition. Each plan uses the strictest limit of the people going." },
  { sel: ".step-plans", title: "Your plans", text: "Tap a plan to edit it. Set its usual time and the window it can move in. A note like \u201cschool 8 to 2\u201d keeps those hours free." },
  { sel: ".button-plan", title: "Plan my day", text: "Every plan moves to the cleanest time that still fits your day, with the reason in one line." },
  // Results
  { sel: ".results-head", title: "Your plan at a glance", text: "How much cleaner the air is at the new times, and anything that should move indoors or needs a mask." },
  { sel: ".play-top", title: "Hear the plan", text: "Tap to hear the whole plan read aloud, in the language picked above." },
  { sel: ".timeline", title: "The day's smog", text: "The higher the shape, the dirtier the air. The dashed line is the limit of the most sensitive person, and the arrows show where each plan moved." },
  { sel: ".cards", title: "Each plan", text: "The old and new time, and the reason. Play reads one person's plan aloud. Tap Why? for the limit and other times that work." },
  { sel: ".listen", title: "Hear the plan", text: "Pick \u0939\u093f\u0902\u0926\u0940 or English and play the plan aloud, for family members who would rather listen than read." },
  { sel: ".share", title: "Send it to the family", text: "Share a link on WhatsApp. It opens on any phone, with no account, and lasts 7 days." },
  { sel: ".morning", title: "Every morning", text: "Add an email for each person. Everyone gets the whole family\u2019s day at 5:30 AM, after confirming once." },
  { sel: ".route", title: "Find a route", text: "A loop to walk or jog from where you are, on a map, with a blue dot that follows you." },
  { sel: ".chat", title: "Ask about this plan", text: "Ask follow-up questions, like \u201cCan Papa still go at 8?\u201d. Answers come from the same forecast." },
];

const PAD = 8;
const GAP = 14;

function visible(el) {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

const EDGE = 12;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const mix = (a, b, t) => a + (b - a) * t;

/** Where the highlight and the card go on screen when the target sits at `r`. */
function layout(r, cardH) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(360, vw - EDGE * 2);
  const below = r.bottom + PAD + GAP;
  const above = r.top - PAD - GAP - cardH;
  let top = vh - cardH - EDGE; // a section taller than the screen: pin the card to the bottom
  if (below + cardH <= vh - EDGE) top = below;
  else if (above >= EDGE) top = above;
  return {
    x: r.left - PAD,
    y: r.top - PAD,
    w: r.width + PAD * 2,
    h: r.height + PAD * 2,
    cx: Math.min(Math.max(EDGE, r.left + r.width / 2 - width / 2), vw - width - EDGE),
    cy: top,
  };
}

/** The scroll position that shows the section and the card together. */
function scrollFor(r, cardH) {
  const vh = window.innerHeight;
  const group = r.height + PAD * 2 + GAP + cardH;
  const space = Math.max(EDGE, (vh - group) / 2); // centred if both fit, otherwise the section starts at the top
  const max = document.documentElement.scrollHeight - vh;
  return Math.min(Math.max(0, window.scrollY + r.top - PAD - space), max);
}

export default function Tour({ onClose }) {
  const [steps] = useState(() =>
    STEPS.map((s) => ({ ...s, el: document.querySelector(s.sel) })).filter((s) => s.el && visible(s.el)),
  );
  const [i, setI] = useState(0);
  const card = useRef(null);
  const spot = useRef(null);
  const shown = useRef(null); // the layout on screen now
  const step = steps[i];
  const last = i === steps.length - 1;

  // One animation moves the page, the highlight and the card together, so nothing chases anything.
  // Positions are written straight to the elements: no React render per frame.
  useLayoutEffect(() => {
    if (!step) return undefined;
    const put = (l) => {
      shown.current = l;
      const box = spot.current.style;
      box.transform = `translate(${l.x}px, ${l.y}px)`;
      box.width = `${l.w}px`;
      box.height = `${l.h}px`;
      card.current.style.transform = `translate(${l.cx}px, ${l.cy}px)`;
    };
    const jump = (y) => window.scrollTo({ top: y, behavior: "instant" });
    const here = () => layout(step.el.getBoundingClientRect(), card.current.offsetHeight);

    card.current.focus({ preventScroll: true });
    const fromY = window.scrollY;
    const toY = scrollFor(step.el.getBoundingClientRect(), card.current.offsetHeight);
    // Look ahead to the exact end position (right for sticky sections too), then come back before anything is painted.
    jump(toY);
    const to = here();
    const from = shown.current;
    let frame = 0;
    let moving = false;

    if (!from || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      put(to);
    } else {
      jump(fromY);
      put(from);
      moving = true;
      const time = Math.min(650, 360 + Math.abs(toY - fromY) * 0.25);
      let began = 0;
      const tick = (now) => {
        began ||= now;
        const t = Math.min(1, (now - began) / time);
        const e = ease(t);
        jump(mix(fromY, toY, e));
        put(Object.fromEntries(Object.keys(to).map((k) => [k, mix(from[k], to[k], e)])));
        if (t < 1) frame = requestAnimationFrame(tick);
        else {
          moving = false;
          put(here());
        }
      };
      frame = requestAnimationFrame(tick);
    }

    // If the person scrolls or turns the phone, stay with the section.
    const follow = () => {
      if (!moving) put(here());
    };
    const interrupt = () => {
      if (!moving) return;
      cancelAnimationFrame(frame);
      moving = false;
      put(here());
    };
    window.addEventListener("scroll", follow, { passive: true });
    window.addEventListener("resize", follow);
    window.addEventListener("wheel", interrupt, { passive: true });
    window.addEventListener("touchmove", interrupt, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", follow);
      window.removeEventListener("resize", follow);
      window.removeEventListener("wheel", interrupt);
      window.removeEventListener("touchmove", interrupt);
    };
  }, [step]);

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

  return (
    <div className="tour" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={spot} className="tour-spot" aria-hidden="true" />
      <div
        ref={card}
        className="tour-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        tabIndex={-1}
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

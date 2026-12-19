import { useCallback, useEffect, useRef, useState } from "react";

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** The time of day shown by the scene and the timeline. `glide` animates to a time, `jump` sets it. */
export function usePlayhead(initial) {
  const [minutes, setMinutes] = useState(initial);
  const current = useRef(initial);
  const frame = useRef(0);

  const jump = useCallback((value) => {
    cancelAnimationFrame(frame.current);
    current.current = value;
    setMinutes(value);
  }, []);

  const glide = useCallback(
    (to, ms = 2200, delay = 0) => {
      if (reducedMotion()) return jump(to);
      cancelAnimationFrame(frame.current);
      const from = current.current;
      const began = performance.now() + delay;
      const step = (now) => {
        const t = Math.min(1, Math.max(0, (now - began) / ms));
        current.current = from + (to - from) * ease(t);
        setMinutes(current.current);
        if (t < 1) frame.current = requestAnimationFrame(step);
      };
      frame.current = requestAnimationFrame(step);
    },
    [jump]
  );

  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  return { minutes, jump, glide };
}

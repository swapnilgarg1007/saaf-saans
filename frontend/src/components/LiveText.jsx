import { useEffect, useRef } from "react";
import { clamp, still } from "../lib/pixels.js";

/** Words that give under the pointer: the letters near it get thinner, like something soft being pressed. */
export default function LiveText({ children }) {
  const root = useRef(null);
  useEffect(() => {
    if (still() || !window.matchMedia("(hover: hover)").matches) return undefined;
    const letters = [...root.current.querySelectorAll("i")];
    const press = letters.map(() => 0);
    const heading = root.current.parentElement;
    let [x, y, frame] = [-999, -999, 0];
    const draw = () => {
      let moving = false;
      // Read every position first, then write, so the browser lays the line out once per frame.
      const boxes = letters.map((el) => el.getBoundingClientRect());
      letters.forEach((el, i) => {
        const b = boxes[i];
        const want = clamp(1 - Math.hypot(x - b.left - b.width / 2, y - b.top - b.height / 2) / 110);
        press[i] += (want - press[i]) * 0.2;
        if (Math.abs(want - press[i]) > 0.01) moving = true;
        el.style.fontVariationSettings = press[i] > 0.01 ? `"wght" ${Math.round(780 - press[i] * 430)}` : "";
      });
      frame = moving ? requestAnimationFrame(draw) : 0;
    };
    const move = (e) => {
      [x, y] = [e.clientX, e.clientY];
      frame ||= requestAnimationFrame(draw);
    };
    const leave = () => {
      x = -999;
      frame ||= requestAnimationFrame(draw);
    };
    heading.addEventListener("pointermove", move);
    heading.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      heading.removeEventListener("pointermove", move);
      heading.removeEventListener("pointerleave", leave);
    };
  }, [children]);
  return (
    <>
      <span className="sr-only">{children}</span>
      <span ref={root} className="live" aria-hidden="true">
        {children.split(" ").map((word, w) => (
          <span key={w}>
            <span className="live-word">{[...word].map((ch, i) => <i key={i}>{ch}</i>)}</span>{" "}
          </span>
        ))}
      </span>
    </>
  );
}

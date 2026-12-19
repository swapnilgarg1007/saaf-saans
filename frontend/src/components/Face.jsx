import { useEffect, useRef } from "react";
import { paintFace, still } from "../lib/pixels.js";

const PM = { grin: 40, smile: 55, meh: 70, mask: 70 };

/** The widget's face on its own. It blinks, and squashes when you poke it. */
export default function Face({ mood }) {
  const canvas = useRef(null);
  useEffect(() => {
    const g = canvas.current.getContext("2d");
    let f = 20;
    paintFace(g, mood, PM[mood], 0, 60);
    if (still()) return undefined;
    const id = setInterval(() => paintFace(g, mood, PM[mood], 0, (f += 6)), 100);
    return () => clearInterval(id);
  }, [mood]);
  const poke = () =>
    !still() &&
    canvas.current.animate([{ transform: "scale(1)" }, { transform: "scale(1.16,.82)" }, { transform: "scale(.93,1.08)" }, { transform: "scale(1)" }], { duration: 420, easing: "ease-out" });
  return <canvas ref={canvas} className="face" width="34" height="34" aria-hidden="true" onPointerDown={poke} />;
}

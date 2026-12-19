import { useEffect, useRef } from "react";
import { still } from "../lib/pixels.js";

const U = 3;

/** Snow inside an open dropdown. It settles on the row you're on, and drops off when you move. */
export default function ListSnow({ list, active }) {
  const ref = useRef(null);
  const row = useRef(active);
  const drop = useRef(false);
  useEffect(() => {
    drop.current = row.current !== active;
    row.current = active;
  }, [active]);
  useEffect(() => {
    const canvas = ref.current;
    const box = list.current;
    if (!box) return undefined;
    const g = canvas.getContext("2d");
    const W = (canvas.width = Math.ceil(canvas.offsetWidth / U));
    const H = (canvas.height = Math.ceil(canvas.offsetHeight / U));
    const top = canvas.offsetTop;
    const calm = still();
    const pile = new Float32Array(W).fill(calm ? 1 : 0);
    let bits = calm ? [] : Array.from({ length: Math.round(W / 4) }, () => ({ x: Math.random() * W, y: Math.random() * H, v: 10 + Math.random() * 14, s: Math.random() * 6 }));
    let [frame, prev] = [0, performance.now()];
    const tick = (now) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      const el = box.children[row.current];
      const edge = el ? Math.round((el.offsetTop - box.scrollTop - top) / U) : -9;
      if (drop.current) {
        drop.current = false;
        pile.forEach((p, x) => {
          if (p > 0.6 && Math.random() < 0.4) bits.push({ x, y: edge, v: 30 + Math.random() * 18, s: 0, once: true });
          pile[x] = 0;
        });
      }
      g.clearRect(0, 0, W, H);
      g.fillStyle = "#fff";
      bits = bits.filter((b) => {
        const y0 = b.y;
        b.y += b.v * dt;
        b.x = (b.x + Math.sin(now / 700 + b.s) * 3 * dt + W) % W;
        const x = b.x | 0;
        if (!b.once && y0 < edge && b.y >= edge - pile[x]) {
          for (let k = -1; k < 2; k++) if (pile[x + k] !== undefined) pile[x + k] = Math.min(2.4, pile[x + k] + 0.6);
          [b.y, b.x] = [-1 - Math.random() * 8, Math.random() * W];
        } else if (b.y > H) {
          if (b.once) return false;
          [b.y, b.x] = [-1, Math.random() * W];
        }
        g.globalAlpha = y0 > edge ? 0.35 : 0.9;
        g.fillRect(b.x | 0, b.y | 0, 1, 1);
        return true;
      });
      g.globalAlpha = 1;
      for (let x = 2; x < W - 2; x++) {
        const p = Math.round(pile[x]);
        if (p) g.fillRect(x, edge - p, 1, p + 1);
      }
      if (!calm) frame = requestAnimationFrame(tick);
    };
    tick(prev);
    return () => cancelAnimationFrame(frame);
  }, [list]);
  return <canvas ref={ref} className="dropdown-snow" aria-hidden="true" />;
}

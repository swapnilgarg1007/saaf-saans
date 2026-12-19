import { useEffect, useRef } from "react";
import { still } from "../lib/pixels.js";

const U = 4; // one snow pixel on screen

/**
 * Pixel snow over its parent. It settles on the top edge of anything inside marked data-snow,
 * and falls off when that thing is typed in or pressed. Stops when it's off screen.
 */
export default function Snow() {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const host = canvas.parentElement;
    const g = canvas.getContext("2d");
    let [W, H, ledges, frame, prev, count] = [0, 0, [], 0, 0, 0];
    let flakes = [];
    const measure = () => {
      const o = host.getBoundingClientRect();
      W = Math.ceil(o.width / U);
      H = Math.ceil(o.height / U);
      if (canvas.width !== W || canvas.height !== H) {
        [canvas.width, canvas.height] = [W, H];
        flakes = Array.from({ length: Math.min(90, Math.round((W * H) / 520)) }, () => ({ x: Math.random() * W, y: Math.random() * H, v: 5 + Math.random() * 9, s: Math.random() * 7, big: Math.random() < 0.2 }));
      }
      const old = new Map(ledges.map((l) => [l.el, l.pile]));
      ledges = [...host.querySelectorAll("[data-snow]")].map((el) => {
        const b = el.getBoundingClientRect();
        const w = Math.round(b.width / U) - 4;
        const pile = old.get(el);
        return { el, x: Math.round((b.left - o.left) / U) + 2, y: Math.round((b.top - o.top) / U), w, pile: pile?.length === w ? pile : new Float32Array(Math.max(0, w)).fill(1.2) };
      });
    };
    const shake = (e) => {
      const l = ledges.find((x) => x.el.contains(e.target));
      if (!l) return;
      const amount = e.type === "input" ? 0.12 : 0.6;
      l.pile.forEach((p, i) => {
        if (p < 0.6 || Math.random() > amount) return;
        l.pile[i] = Math.max(0, p - 1.6);
        if (flakes.length < 170) flakes.push({ x: l.x + i, y: l.y - 1, v: 24 + Math.random() * 18, s: 0, once: true });
      });
    };
    const tick = (now) => {
      const dt = Math.min(0.05, (now - prev) / 1000 || 0.016);
      prev = now;
      if (count++ % 20 === 0) measure();
      g.clearRect(0, 0, W, H);
      g.fillStyle = "#fff";
      flakes = flakes.filter((p) => {
        const y0 = p.y;
        p.y += p.v * dt;
        if (!p.once) p.x = (p.x + Math.sin(now / 900 + p.s) * 3 * dt + W) % W;
        const x = p.x | 0;
        const l = !p.once && ledges.find((e) => x >= e.x && x < e.x + e.w && y0 < e.y && p.y >= e.y - 1);
        if (l) {
          for (let k = -1; k < 2; k++) if (l.pile[x - l.x + k] !== undefined) l.pile[x - l.x + k] = Math.min(2.6, l.pile[x - l.x + k] + 0.5);
        }
        if (l || p.y > H) {
          if (p.once) return false;
          [p.y, p.x] = [-1, Math.random() * W];
          return true;
        }
        if (p.big) {
          g.fillRect(x - 1, p.y | 0, 3, 1);
          g.fillRect(x, (p.y | 0) - 1, 1, 3);
        } else g.fillRect(x, p.y | 0, 1, 1);
        return true;
      });
      for (const l of ledges) l.pile.forEach((p, i) => p >= 0.6 && g.fillRect(l.x + i, l.y - Math.round(p), 1, Math.round(p) + 1));
      frame = requestAnimationFrame(tick);
    };
    if (still()) {
      tick(0);
      cancelAnimationFrame(frame);
      return undefined;
    }
    let seen = false;
    const wake = () => {
      cancelAnimationFrame(frame);
      if (seen && !document.hidden) {
        prev = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    const watcher = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      wake();
    });
    watcher.observe(host);
    host.addEventListener("input", shake);
    host.addEventListener("pointerdown", shake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      cancelAnimationFrame(frame);
      watcher.disconnect();
      host.removeEventListener("input", shake);
      host.removeEventListener("pointerdown", shake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);
  return <canvas ref={ref} className="snow" aria-hidden="true" />;
}

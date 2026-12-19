import { useEffect, useRef } from "react";
import { clamp, mix3, still } from "../lib/pixels.js";
import { skyLight, sunAt } from "../lib/skyLight.js";

const U = 6; // one sky pixel on screen
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

/**
 * The air behind the page. Its light follows `air.current.minute` and its haze follows `air.current.pm`.
 * The pointer wipes the haze like breath on a window. It gathers round anything marked data-haze,
 * and typing there blows it away. With `bleed` it also covers the header above its parent.
 */
export default function Sky({ air, bleed = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const host = canvas.parentElement;
    const g = canvas.getContext("2d");
    const calm = still();
    let [W, H, img, wiped, boxes, frame, prev, count, seen] = [0, 0, null, null, [], 0, 0, 0, false];
    const shown = { minute: air.current.minute, pm: air.current.pm };

    const measure = () => {
      if (bleed) {
        const above = host.getBoundingClientRect().top + window.scrollY;
        canvas.style.top = `${-above}px`;
        canvas.style.height = `${above + host.offsetHeight}px`;
      }
      const o = canvas.getBoundingClientRect();
      const [w, h] = [Math.ceil(o.width / U), Math.ceil(o.height / U)];
      if (!w || !h) return;
      if (w !== W || h !== H) {
        [canvas.width, canvas.height, W, H] = [w, h, w, h];
        img = g.createImageData(W, H);
        img.data.fill(255);
        wiped = new Float32Array(W * H);
      }
      boxes = [...host.querySelectorAll("[data-haze]")].map((el) => {
        const b = el.getBoundingClientRect();
        return { el, x0: (b.left - o.left) / U, x1: (b.right - o.left) / U, y0: (b.top - o.top) / U, y1: (b.bottom - o.top) / U };
      });
    };
    const wipe = (cx, cy, r, power = 1) => {
      for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(H, cy + r); y++) {
        for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(W, cx + r); x++) {
          const k = clamp((1 - Math.hypot(x - cx, y - cy) / r) * 2) * power;
          if (k > wiped[y * W + x]) wiped[y * W + x] = k;
        }
      }
    };
    const draw = (now) => {
      const light = skyLight(shown.minute, shown.pm);
      const orb = sunAt(shown.minute);
      const [ox, oy, r] = [orb.x * W, orb.y * H, Math.max(9, Math.min(W, H) * 0.12)];
      const glow = orb.sun ? [255, 246, 214] : [255, 240, 222];
      const t = now / 1000;
      const d = img.data;
      const deep = light.dark ? 0.75 : 0.62;
      for (let y = 0, n = 0; y < H; y++) {
        const v = y / H;
        const band = v * 8;
        const roll = Math.sin(y * 0.21 + t * 0.12) * 5;
        for (let x = 0; x < W; x++, n++) {
          const th = BAYER[(y & 3) * 4 + (x & 3)];
          let c = mix3(light.top, light.low, (Math.floor(band) + (band % 1 > th ? 1 : 0)) / 8);
          const far = Math.hypot(x - ox, y - oy);
          if (far < r) {
            if (orb.sun || Math.hypot(x - ox - r * 0.45, y - oy + r * 0.3) > r * 0.9) c = mix3(c, glow, light.dark ? 0.26 : 0.75);
          } else if (far < r * 1.7 && (1 - (far - r) / (r * 0.7)) * 0.5 > th) c = mix3(c, glow, light.dark ? 0.1 : 0.35);
          // Two slow banks of haze, thicker near the ground.
          const bank = 0.5 + 0.28 * Math.sin((x + roll) * 0.045 + t * 0.11) + 0.22 * Math.sin((x - roll) * 0.103 - t * 0.17 + y * 0.06);
          let fog = light.haze * (0.2 + 0.95 * v) * bank * 1.25;
          for (const b of boxes) {
            const away = Math.max(b.x0 - x, x - b.x1, b.y0 - y, y - b.y1);
            if (away < 5) fog += (1 - Math.max(0, away) / 5) * (0.2 + 0.5 * light.haze);
          }
          fog = clamp(fog - wiped[n] * 1.2, 0, 1.1) * 3;
          const step = Math.min(3, Math.floor(fog) + (fog % 1 > th ? 1 : 0)) / 3;
          if (step) c = mix3(c, light.fog, step * deep);
          if ((y - (H - 10)) / 8 > th) c = [255, 255, 255]; // dissolves into the page
          const i = n * 4;
          d[i] = c[0];
          d[i + 1] = c[1];
          d[i + 2] = c[2];
        }
      }
      g.putImageData(img, 0, 0);
      document.documentElement.style.setProperty("--on-sky", light.ink);
    };
    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      if (now - prev < 30) return; // about 30 a second is plenty for haze
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      if (count++ % 15 === 0) measure();
      const k = 1 - Math.exp(-dt * 8);
      shown.minute += (air.current.minute - shown.minute) * k;
      shown.pm += (air.current.pm - shown.pm) * k;
      for (let i = 0; i < wiped.length; i++) if (wiped[i]) wiped[i] = Math.max(0, wiped[i] - dt * 0.28); // it creeps back
      if (img) draw(now);
    };
    const move = (e) => {
      if (!W) return;
      const o = canvas.getBoundingClientRect();
      wipe((e.clientX - o.left) / U, (e.clientY - o.top) / U, 15);
    };
    const blow = (e) => {
      const b = boxes.find((x) => x.el.contains(e.target));
      if (!b) return;
      for (let i = 0; i < 3; i++) {
        const side = Math.random() < 0.5;
        wipe(b.x0 + Math.random() * (b.x1 - b.x0), side ? b.y0 - 2 : b.y1 + 2, 9 + Math.random() * 7);
      }
    };
    measure();
    if (calm) {
      const id = setInterval(() => {
        measure();
        if (img) Object.assign(shown, air.current), draw(0);
      }, 400);
      return () => {
        clearInterval(id);
        document.documentElement.style.removeProperty("--on-sky");
      };
    }
    if (img) draw(0);
    const wake = () => {
      cancelAnimationFrame(frame);
      if (seen && !document.hidden) frame = requestAnimationFrame(tick);
    };
    const watcher = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      wake();
    });
    watcher.observe(canvas);
    window.addEventListener("pointermove", move, { passive: true });
    host.addEventListener("input", blow);
    document.addEventListener("visibilitychange", wake);
    return () => {
      cancelAnimationFrame(frame);
      watcher.disconnect();
      window.removeEventListener("pointermove", move);
      host.removeEventListener("input", blow);
      document.removeEventListener("visibilitychange", wake);
      document.documentElement.style.removeProperty("--on-sky");
    };
  }, [air, bleed]);
  return <canvas ref={ref} className="sky" aria-hidden="true" />;
}

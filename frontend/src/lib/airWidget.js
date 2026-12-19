import { ADULT_LIMIT, airRamp, clamp, css, feelsLike, LIMIT, MASK, mix, mix3, moodOf, paintFace, ramp, still } from "./pixels.js";
import { formatTime, toHHMM } from "./time.js";

const W = 87;
const H = 59;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const daySky = ramp([[38, "#12a596"], [60, "#6fae97"], [78, "#c9975f"], [98, "#9c5f66"]]);
const clock = (m) => formatTime(toHHMM(m % 1440));

/**
 * What the widget shows, worked out from the forecast. `hours` starts at a midnight; `from` is the first hour shown
 * and `now` the minute it opens on, both in minutes after that midnight.
 */
export function widgetDay(hours, from, now) {
  const pm = [];
  for (let i = 0; i < 24; i++) pm.push(hours[from / 60 + i] ?? pm.at(-1) ?? null);
  const next = hours[from / 60 + 24] ?? pm[23];
  if (pm.some((v) => v == null)) return null;
  let best = null;
  for (let i = 0; i < 24; i++) {
    const hour = (from / 60 + i) % 24;
    if (hour < 6 || hour > 20 || i * 60 < now - from) continue; // daylight hours that haven't passed
    if (best === null || pm[i] < pm[best]) best = i;
  }
  if (best === null) return null;
  return { pm: [...pm, next], from, start: now - from, best: best * 60, bestPm: pm[best], fits: pm[best] <= LIMIT, tomorrow: from + best * 60 >= 1440 };
}

/** The same words the planner's rules would give, for a child or elder (60) or a healthy adult (120). */
export function verdictFor(pm, isBest, tomorrow, limit = LIMIT) {
  const adult = limit === ADULT_LIMIT;
  if (pm > limit && (adult || pm <= MASK)) return isBest ? "Cleanest hour, still smoggy" : adult ? "Stay in" : "Better to wait";
  if (pm > MASK) return adult ? "Go with an N95" : "Stay in, or wear an N95";
  if (isBest) return tomorrow ? "Best time, tomorrow" : "The best time to go out";
  if (!adult) return "Good for children and elders";
  return pm <= LIMIT ? "Good for adults" : "Okay for adults";
}

/** Draws the widget into `root` and returns a function that removes it. */
export function mountAirWidget(root, day, { small: startSmall = false, intro = true, adult = false, onAdult } = {}) {
  const { pm: PM, from, best, bestPm, fits, tomorrow } = day;
  let limit = adult ? ADULT_LIMIT : LIMIT;
  const feel = (v) => feelsLike(v, limit); // the same air, coloured for who is going
  const calm = still();
  const marks = [0, 6, 12, 18, 24].map((i) => `<span>${clock(from + i * 60)}</span>`).join("");
  root.innerHTML = `
    <canvas class="air-sky" width="${W}" height="${H}" aria-hidden="true"></canvas>
    <button class="air-face" type="button" aria-label="Poke the face"><canvas width="34" height="34"></canvas></button>
    <button class="air-now" type="button">Now</button>
    <button class="air-fold" type="button" aria-label="Make small"><i></i></button>
    <div class="air-told"><div class="air-time"></div><div class="air-pm"><b></b><span></span></div><div class="air-word"></div></div>
    <div class="air-slide"><div class="air-bars" aria-hidden="true">${PM.slice(0, 24).map(() => `<i></i>`).join("")}</div>
      <input type="range" min="0" max="1425" step="15" aria-label="Time of day">
      <div class="air-ball"><canvas width="11" height="11"></canvas></div><div class="air-hours" aria-hidden="true">${marks}</div></div>
    <div class="air-who" role="group" aria-label="Who is going out"><button type="button">Child, elder or asthma</button><button type="button">Adult</button></div>
    <button class="air-pill" type="button"><span><b>${fits ? "Go out" : "Cleanest"} at ${clock(from + best)}</b><span>${Math.round(bestPm)} PM2.5${tomorrow ? ", tomorrow" : ""}</span></span></button>`;
  const $ = (s) => root.querySelector(s);
  const sky = $(".air-sky").getContext("2d");
  const faceCtx = $(".air-face canvas").getContext("2d");
  const ballCtx = $(".air-ball canvas").getContext("2d");
  const img = sky.createImageData(W, H);
  const [face, input, ball, timeEl, wordEl, pmEl] = [".air-face", "input", ".air-ball", ".air-time", ".air-word", ".air-pm b"].map($);
  const pmAt = (t) => {
    const h = clamp(t / 60, 0, 23.99);
    return mix(PM[h | 0], PM[(h | 0) + 1], h % 1);
  };

  const nowAt = Math.round(day.start / 15) * 15;
  let goal = calm || !intro ? best : day.start;
  let at = goal;
  input.value = goal;
  let tour = null;
  let [squash, squashV, tilt, hop, hopV, wide, frame, prev] = [0, 0, 0, 0, 0, 80, 0, 0];
  let [running, seen, mood, painted, shown] = [false, false, "", -1, ""];
  let puffs = [];
  const bars = [...root.querySelectorAll(".air-bars i")];
  const whoButtons = [...root.querySelectorAll(".air-who button")];
  const soot = Array.from({ length: 46 }, () => ({ x: Math.random() * W, y: Math.random() * H, v: 5 + Math.random() * 9, s: Math.random() * 7, big: Math.random() < 0.2 }));

  const paintSky = (t, pm) => {
    const light = clamp(Math.min((t - 360) / 110, (1120 - t) / 110));
    const top = mix3([30, 20, 66], daySky(feel(pm)), light);
    const low = mix3(top, light > 0.5 ? [255, 236, 214] : [150, 92, 130], 0.2 + 0.22 * light);
    const sun = t > 350 && t < 1110;
    const k = sun ? clamp((t - 350) / 760) : ((t + 1440 - 1110) % 1440) / 680;
    const sx = W * mix(0.1, 0.9, k);
    const sy = 46 - Math.sin(k * Math.PI) * 34;
    const haze = clamp((feel(pm) - 55) / 40);
    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0; x < W; x++, i += 4) {
        const th = BAYER[(y & 3) * 4 + (x & 3)];
        const band = (y / H) * 6;
        let c = mix3(top, low, (Math.floor(band) + (band % 1 > th ? 1 : 0)) / 6);
        const d = Math.hypot(x - sx, y - sy);
        if (sun ? d < 7 : d < 6 && Math.hypot(x - sx - 3, y - sy + 2) > 5) c = mix3(sun ? [255, 244, 196] : [255, 248, 220], c, haze * 0.6);
        const bank = Math.sin(x * 0.11 + 1) * 3 + Math.sin(x * 0.23 + 2) * 2;
        if (haze * clamp((y - 22 - bank) / 26) * 0.8 > th * 0.95) c = mix3(c, [110, 78, 92], 0.62); // smog lies low
        [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]] = [...c, 255];
      }
    }
  };
  const paintBall = (pm) => {
    const r = (x, y, w, h, c) => {
      ballCtx.fillStyle = c;
      ballCtx.fillRect(x, y, w, h);
    };
    ballCtx.clearRect(0, 0, 11, 11);
    for (const [a, b, c] of [[3, 0, 5], [1, 1, 9], [0, 3, 11]]) r(a, b, c, 11 - 2 * b, "#2b1230");
    for (const [a, b, c] of [[3, 1, 5], [2, 2, 7], [1, 3, 9]]) r(a, b, c, 11 - 2 * b, "#f4fbff");
    r(4, 4, 3, 3, css(airRamp(feel(pm))));
    r(3, 9, 5, 1, "#b9d3e2");
  };

  const tick = (now) => {
    if (!running) return;
    const dt = Math.min(0.05, (now - prev) / 1000 || 0.016);
    const follow = (rate) => (calm ? 1 : 1 - Math.exp(-dt * rate));
    const was = at;
    prev = now;
    frame += 1;
    if (tour) {
      const k = clamp((now - tour.t0) / tour.ms);
      at = mix(tour.a, best, k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
      if (k === 1) tour = null;
    } else at += (goal - at) * follow(13);
    if (!tour && Math.abs(goal - at) < 0.3) at = goal;

    const pm = pmAt(at);
    const speed = (at - was) / dt;
    const m = moodOf(pm, limit);
    if (m !== mood) {
      if (m === "grin" && !calm) hopV = 190; // a hop when the air turns clean
      else squashV += 3;
      mood = m;
    }
    tilt += (clamp(speed / 90, -14, 14) - tilt) * follow(9);
    squashV += (-squash * 260 - squashV * 13) * dt;
    squash += squashV * dt;
    hopV -= 820 * dt;
    hop += hopV * dt;
    if (hop <= 0) {
      if (hopV < -120) squashV -= 4;
      hop = hopV = 0;
    }
    const s = clamp(squash, -0.25, 0.25);
    if (!calm) face.style.transform = `translate3d(0,${-hop * (root.classList.contains("small") ? 0.2 : 1)}px,0) rotate(${tilt.toFixed(2)}deg) scale(${(1 + s).toFixed(3)},${(1 - s).toFixed(3)})`;
    paintFace(faceCtx, m, feel(pm), clamp((at - 720) / 500, -1, 1), frame, limit === LIMIT);
    paintBall(pm);
    ball.style.transform = `translate3d(${(at / 1440) * (root.clientWidth - 40)}px,${-Math.min(6, Math.abs(speed) / 200)}px,0)`;

    const rounded = Math.round(at);
    if (rounded !== painted) {
      painted = rounded;
      paintSky((from + at) % 1440, pm);
      root.style.setProperty("--c", css(airRamp(feel(pm))));
    }
    sky.putImageData(img, 0, 0);
    const dirty = clamp((feel(pm) - 52) / 28); // soot only falls when the air is dirty
    sky.fillStyle = "#3f2638";
    const step = calm ? 0 : dt;
    for (const p of soot.slice(0, Math.round(dirty * soot.length))) {
      p.y += p.v * 0.35 * step;
      p.x = (p.x + (Math.sin(now / 900 + p.s) * 3 - clamp(speed / 60, -14, 14)) * step + W) % W;
      if (p.y > H) [p.y, p.x] = [-1, Math.random() * W];
      const [x, y] = [p.x | 0, p.y | 0];
      if (p.big) {
        sky.fillRect(x - 1, y, 3, 1);
        sky.fillRect(x, y - 1, 1, 3);
      } else sky.fillRect(x, y, 1, 1);
    }
    if (m === "cough" && frame % 46 === 4 && !calm) for (let i = 0; i < 5; i++) puffs.push({ x: 44, y: 34, vx: (Math.random() - 0.5) * 26, vy: 4 + Math.random() * 9, a: 1 });
    if ((m === "grin" || m === "smile") && frame % 150 < 24 && frame % 4 === 0 && !calm) puffs.push({ x: 58, y: 39, vx: 7 + Math.random() * 8, vy: -2 - Math.random() * 5, a: 1.5, clean: true }); // breath on a cold day
    puffs = puffs.filter((p) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.a -= dt * 1.3;
      sky.fillStyle = p.clean ? "#fff" : "#463044";
      if (p.a > 0) sky.fillRect(p.x | 0, p.y | 0, 2, 2);
      return p.a > 0;
    });

    // The letters are squeezed in smog. In clean air they open up and breathe.
    const clean = clamp(1 - (feel(pm) - 40) / 48);
    wide += (mix(76, 116, clean) - wide) * follow(8);
    timeEl.style.fontVariationSettings = `"wdth" ${(wide + (calm ? 0 : Math.sin(now / 1100) * 3 * clean)).toFixed(1)},"wght" 800`;
    const t15 = Math.round(at / 15) * 15;
    const text = `${clock(from + t15)}|${Math.round(pm)}|${limit}`;
    if (text !== shown) {
      shown = text;
      const said = verdictFor(pm, t15 === best, tomorrow, limit);
      const word = t15 === nowAt && t15 !== best ? `Now: ${said[0].toLowerCase()}${said.slice(1)}` : said;
      timeEl.textContent = clock(from + t15);
      pmEl.textContent = Math.round(pm);
      wordEl.textContent = word;
      input.setAttribute("aria-valuetext", `${clock(from + t15)}, PM2.5 ${Math.round(pm)}. ${word}`);
    }
    requestAnimationFrame(tick);
  };

  const wake = () => {
    const on = seen && !document.hidden;
    if (on && !running) {
      running = true;
      prev = performance.now();
      requestAnimationFrame(tick);
    } else if (!on) running = false;
  };
  const watcher = new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    wake();
  });
  watcher.observe(root);
  document.addEventListener("visibilitychange", wake);

  const toBest = (ms) => {
    goal = best;
    input.value = best;
    if (!calm) tour = { a: at, t0: performance.now(), ms };
  };
  const first = calm || !intro ? 0 : setTimeout(() => toBest(2400), 1000); // it shows the right time on its own, once
  const fold = (on, focus = true) => {
    root.classList.toggle("small", on);
    if (on) toBest(500);
    if (focus) $(on ? ".air-pill" : ".air-fold").focus({ preventScroll: true });
  };
  const pick = (isAdult) => {
    limit = isAdult ? ADULT_LIMIT : LIMIT;
    bars.forEach((el, i) => {
      el.style.setProperty("--b", css(airRamp(feel(PM[i]))));
      el.classList.toggle("ok", PM[i] <= Math.min(limit, MASK));
    });
    $(".air-pm span").textContent = `PM2.5, limit ${limit}`;
    painted = -1; // redraw the sky in the new colours
    whoButtons.forEach((b, i) => b.setAttribute("aria-pressed", String((i === 1) === isAdult)));
  };
  pick(adult);
  whoButtons.forEach((b, i) =>
    b.addEventListener("click", () => {
      pick(i === 1);
      squashV += 5;
      onAdult?.(i === 1);
    }),
  );
  input.addEventListener("input", () => {
    clearTimeout(first);
    tour = null;
    const v = Number(input.value);
    const near = Math.abs(v - best) <= 15; // the best hour pulls a little
    if (near && goal !== best) navigator.vibrate?.(12);
    goal = near ? best : v;
  });
  face.addEventListener("click", () => {
    if (root.classList.contains("small")) return fold(false);
    squashV += 7;
    return undefined;
  });
  $(".air-now").addEventListener("click", () => {
    clearTimeout(first);
    tour = null;
    input.value = nowAt;
    goal = nowAt;
  });
  $(".air-fold").addEventListener("click", () => fold(true));
  $(".air-pill").addEventListener("click", () => fold(false));
  root.classList.toggle("small", startSmall);

  return () => {
    clearTimeout(first);
    running = false;
    seen = false;
    watcher.disconnect();
    document.removeEventListener("visibilitychange", wake);
    root.innerHTML = "";
  };
}

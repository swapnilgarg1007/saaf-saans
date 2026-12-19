// Shared by everything drawn in pixels: the colour ramp for PM2.5, small maths, and the face.
export const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const mix = (a, b, k) => a + (b - a) * k;
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const mix3 = (a, b, k) => a.map((v, i) => mix(v, b[i], k));
export const css = (c) => `rgb(${c.map(Math.round)})`;
export const ramp = (stops) => {
  const s = stops.map(([v, c]) => [v, hex(c)]);
  return (v) => {
    let i = 1;
    while (i < s.length - 1 && s[i][0] < v) i++;
    return mix3(s[i - 1][1], s[i][1], clamp((v - s[i - 1][0]) / (s[i][0] - s[i - 1][0])));
  };
};

// The two limits in backend/src/rules.py: children, elders, asthma and heart conditions, or healthy adults.
export const LIMIT = 60;
export const ADULT_LIMIT = 120;
export const MASK = 90;
/** Clean to dirty, for one PM2.5 value. */
export const airRamp = ramp([[35, "#2fd0a6"], [58, "#b5e04c"], [68, "#ffc52e"], [84, "#ff8a3c"], [100, "#f0506a"]]);
const skin = ramp([[40, "#ffd02e"], [62, "#f7c53c"], [80, "#dcb35a"], [98, "#b9a276"]]);

/** A healthy adult copes with more, so the same air is drawn milder: 90, where the mask starts, turns yellow. */
export const feelsLike = (pm, limit) => (limit === ADULT_LIMIT ? pm / 1.4 : pm);

export function moodOf(pm, limit = LIMIT) {
  if (limit === ADULT_LIMIT) return pm > limit ? "cough" : pm > MASK ? "mask" : pm > LIMIT ? "smile" : "grin";
  return pm > MASK ? "mask" : pm > 76 ? "cough" : pm > limit ? "meh" : pm > 48 ? "smile" : "grin";
}

/** The round face in a red scarf, on a 34 x 34 canvas. `look` is -1 (left) to 1 (right); `f` is the frame number. */
export function paintFace(g, mood, pm, look = 0, f = 60, cap = false) {
  const INK = "#2b1230";
  const r = (x, y, w, h, c) => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  };
  const base = skin(pm);
  const body = css(base);
  const shade = css(mix3(base, [130, 60, 40], 0.32));
  const light = css(mix3(base, [255, 255, 255], 0.5));
  g.clearRect(0, 0, 34, 34);
  const cy = 14 + (mood === "cough" && f % 46 < 9 ? 1 : 0); // the head dips on a cough
  for (let y = -13; y <= 13; y++) {
    const w = Math.round(Math.sqrt(13.4 ** 2 - y * y));
    const s = y > 5 ? 4 : 2;
    r(17 - w, cy + y, w * 2, 1, y > 10 ? shade : body);
    r(17 + w - s, cy + y, s, 1, shade);
  }
  r(9, cy - 9, 4, 2, light);
  r(7, cy - 7, 2, 3, light);
  if (cap) { // a woolly cap, for a child or an elder
    for (let y = -13; y <= -7; y++) {
      const w = Math.round(Math.sqrt(13.4 ** 2 - y * y)) + 1;
      r(17 - w, cy + y, w * 2, 1, "#16a394");
    }
    r(4, cy - 7, 26, 3, "#f4fbff");
    for (let i = 0; i < 12; i++) r(5 + i * 2, cy - 6, 1, 1, "#b7d9d6");
    for (let i = 0; i < 6; i++) r(10 + i * 3, cy - 10 + (i % 2), 1, 1, "#0d7469");
    r(14, cy - 14, 6, 4, "#f4fbff");
  }
  r(5, 25, 24, 5, "#e23350"); // the scarf
  r(4, 26, 26, 3, "#e23350");
  r(21, 28, 6, 6, "#e23350");
  for (let i = 0; i < 12; i++) r(5 + i * 2, 26 + (i % 2) * 2, 1, 1, "#9c1636");
  r(21, 30, 6, 1, "#9c1636");
  for (const x of [21, 23, 25]) r(x, 33, 1, 1, "#f4fbff");

  const dx = Math.round(look * 1.6);
  const e = cy - 1;
  if (mood === "grin") {
    for (const x of [9, 20]) { r(x, e, 1, 2, INK); r(x + 1, e - 1, 3, 1, INK); r(x + 4, e, 1, 2, INK); }
  } else if (mood === "cough") {
    for (const [x, s] of [[10, 1], [23, -1]]) for (const [a, b] of [[0, -2], [1, -1], [2, 0], [1, 1], [0, 2]]) r(x + a * s, e + b, 1, 1, INK);
  } else if (f % 230 < 7) {
    r(10, e, 3, 1, INK);
    r(21, e, 3, 1, INK);
  } else {
    for (const x of [10, 21]) {
      r(x + dx, e - 2, 3, 4, INK);
      r(x + dx, e - 2, 1, 1, "#fff");
      if (mood !== "smile") r(x === 10 ? x - 1 : x + 1, e - (cap ? 3 : 5), 3, 1, INK);
    }
  }
  const y = cy + 4;
  if (mood === "grin" || mood === "smile") { r(6, y - 1, 3, 2, "#ff7a6b"); r(25, y - 1, 3, 2, "#ff7a6b"); }
  if (mood === "grin") {
    r(11, y, 12, 1, INK); r(12, y + 1, 10, 1, "#fff"); r(12, y + 2, 10, 1, "#c4173c"); r(13, y + 3, 8, 1, "#c4173c"); r(15, y + 4, 4, 1, "#ff7a6b");
    r(11, y + 1, 1, 2, INK); r(22, y + 1, 1, 2, INK); r(12, y + 3, 1, 1, INK); r(21, y + 3, 1, 1, INK); r(13, y + 4, 2, 1, INK); r(19, y + 4, 2, 1, INK); r(15, y + 5, 4, 1, INK);
  }
  if (mood === "smile") { r(12, y, 1, 1, INK); r(13, y + 1, 1, 1, INK); r(14, y + 2, 6, 1, INK); r(20, y + 1, 1, 1, INK); r(21, y, 1, 1, INK); }
  if (mood === "meh") { r(13, y + 2, 3, 1, INK); r(16, y + 1, 3, 1, INK); r(19, y + 2, 2, 1, INK); }
  if (mood === "cough") { r(15, y + 1, 4, 4, INK); r(16, y + 3, 2, 1, "#c4173c"); }
  if (mood === "mask") {
    r(4, y, 5, 1, "#fff"); r(25, y, 5, 1, "#fff"); r(8, y - 1, 18, 8, "#f4fbff"); r(13, y - 2, 8, 1, "#f4fbff");
    r(8, y + 2, 18, 1, "#c3d6e2"); r(11, y + 6, 12, 1, "#c3d6e2"); r(8, y + 6, 2, 1, "#e23350");
  }
}

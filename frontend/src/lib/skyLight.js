import { clamp, mix, mix3, ramp } from "./pixels.js";

// The light at each time of day: [minute, top of the sky, bottom of the sky].
const DAY = [
  [0, "#24123c", "#3d2152"], [330, "#24123c", "#3d2152"], [400, "#f0a08d", "#ffcfae"], [540, "#ffc792", "#ffe4bd"], [720, "#ffd884", "#fff0c8"],
  [930, "#ffd287", "#ffeecb"], [1020, "#ffa48c", "#ffd2b4"], [1085, "#ee8088", "#ffb79f"], [1135, "#57295c", "#83395f"], [1200, "#24123c", "#3d2152"], [1440, "#24123c", "#3d2152"],
];
const top = ramp(DAY.map(([m, a]) => [m, a]));
const low = ramp(DAY.map(([m, , b]) => [m, b]));
const luminance = (c) => c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);

/** Colours for one time of day and one PM2.5 value. `haze` is 0.12 in clean air and 1 in thick smog. */
export function skyLight(minute, pm) {
  const t = ((minute % 1440) + 1440) % 1440;
  const a = top(t);
  const b = low(t);
  const dark = luminance(mix3(a, b, 0.35)) < 0.21;
  return { top: a, low: b, fog: dark ? [92, 66, 100] : [196, 158, 166], haze: mix(0.12, 1, clamp((pm - 45) / 45)), dark, ink: dark ? "#fff4ee" : "#2b1230" };
}

/** Where the sun (or moon) is, as fractions of the width and height. */
export function sunAt(minute) {
  const t = ((minute % 1440) + 1440) % 1440;
  const sun = t >= 350 && t <= 1110;
  const k = sun ? (t - 350) / 760 : ((t + 1440 - 1110) % 1440) / 680;
  return { sun, x: mix(0.08, 0.92, k), y: 0.78 - Math.sin(k * Math.PI) * 0.6 };
}

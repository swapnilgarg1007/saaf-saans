// A made-up neighbourhood for the preview: streets, houses, a park and three loops. Not a real place.
const O = [77.2, 28.6];
let size = 1; // the neighbourhood grows or shrinks so the sample loop matches the minutes asked for
const p = ([x, y]) => [O[0] + (x * size) / 97800, O[1] + (y * size) / 111320];

// Streets cross at these points. They wander a little, as real ones do.
const at = (i, j) => [i * 190 + 24 * Math.sin(i * 1.7 + j * 0.6), j * 150 + 18 * Math.sin(i * 0.8 + j * 1.9)];
const span = (n, f) => Array.from({ length: n }, (_, k) => f(k));
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Rounds the corners of a line, by up to `r` metres. */
function bend(pts, r) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const near = (q) => lerp(b, q, Math.min(0.5, r / (Math.hypot(q[0] - b[0], q[1] - b[1]) || 1)));
    const [s, e] = [near(a), near(c)];
    for (let t = 0; t <= 1; t += 0.2) out.push(lerp(lerp(s, b, t), lerp(b, e, t), t));
  }
  out.push(pts.at(-1));
  return out;
}

// The path round the park, as angles from its middle.
const MID = [480, 372];
const ring = (deg, k = 1) => {
  const t = (deg * Math.PI) / 180;
  const wobble = k * (1 + 0.07 * Math.sin(3 * t + 1) + 0.04 * Math.cos(5 * t));
  return [MID[0] + 222 * wobble * Math.cos(t), MID[1] + 158 * wobble * Math.sin(t)];
};

const feature = (type, coordinates, properties = {}) => ({ type: "Feature", properties, geometry: { type, coordinates } });
const way = (pts) => feature("LineString", pts.map(p));
const poly = (pts) => feature("Polygon", [[...pts, pts[0]].map(p)]);
const inPark = (i, j) => i >= 1 && i < 4 && j >= 1 && j < 4;

function neighbourhood() {
  const streets = [];
  const roads = [];
  const houses = [];
  const greens = [];
  const trees = [];
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = -11; k <= 11; k++) {
    (k === -3 ? roads : streets).push(way(bend(span(25, (n) => at(n - 12, k)), 40)));
    (k === -4 || k === 7 ? roads : streets).push(way(bend(span(25, (n) => at(k, n - 12)), 40)));
  }
  for (let i = -11; i < 11; i++) {
    for (let j = -11; j < 11; j++) {
      if (inPark(i, j)) continue;
      const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      const spot = (u, v) => lerp(lerp(a, b, u), lerp(d, c, u), v);
      const box = (u0, v0, u1, v1) => poly([spot(u0, v0), spot(u1, v0), spot(u1, v1), spot(u0, v1)]);
      if (random() < 0.06) {
        greens.push(box(0.1, 0.12, 0.9, 0.88));
        continue;
      }
      const across = 3 + Math.floor(random() * 3);
      for (const [v0, v1] of [[0.12, 0.46], [0.54, 0.88]]) {
        for (let n = 0; n < across; n++) {
          if (random() < 0.12) continue;
          const u = 0.09 + (n * 0.82) / across;
          const deep = v0 < 0.5 ? [v0, v1 - random() * 0.1] : [v0 + random() * 0.1, v1];
          houses.push(box(u, deep[0], u + 0.82 / across - 0.025 - random() * 0.03, deep[1]));
        }
      }
    }
  }
  for (let n = 0; n < 90; n++) {
    const deg = random() * 360;
    const k = n % 2 ? 1.14 + random() * 0.12 : 0.5 + random() * 0.36;
    trees.push(feature("Point", p(ring(deg, k)), { r: 0.7 + random() * 0.6 }));
  }
  const inner = 0.04; // the park stops just short of the streets round it
  const corner = (i, j) => lerp(at(i, j), MID, inner);
  const edge = [...span(3, (n) => corner(1 + n, 1)), ...span(3, (n) => corner(4, 1 + n)), ...span(3, (n) => corner(4 - n, 4)), ...span(3, (n) => corner(1, 4 - n))];
  const park = bend([...edge, edge[0]], 26);
  const lake = span(40, (n) => {
    const t = (n / 40) * 2 * Math.PI;
    const k = 1 + 0.16 * Math.sin(2 * t + 0.6) + 0.1 * Math.cos(3 * t);
    return [MID[0] + 25 + 88 * k * Math.cos(t), MID[1] + 8 + 46 * k * Math.sin(t)];
  });
  const paths = [way(span(73, (n) => ring(n * 5))), way(bend([ring(110), [430, 450], [380, 330], ring(235)], 60)), way([at(1, 2), ring(200)]), way([at(1, 3), ring(160)]), way([at(4, 3), ring(20)])];
  const names = [feature("Point", p([MID[0] + 25, MID[1] + 8]), { name: "Lake", water: true }), feature("Point", p([MID[0] - 20, MID[1] + 98]), { name: "Sample Park" })];

  const all = { streets, roads, houses, greens, trees, names, paths, park: [poly(park)], lake: [poly(lake)] };
  const wide = (a, b) => ["interpolate", ["exponential", 1.6], ["zoom"], 13, a, 17, b];
  const layer = (source, type, paint, layout = {}, id = source) => ({ id, source, type, paint, layout });
  const round = { "line-cap": "round", "line-join": "round" };
  return {
    version: 8,
    sources: Object.fromEntries(Object.entries(all).map(([name, features]) => [name, { type: "geojson", data: { type: "FeatureCollection", features } }])),
    layers: [
      { id: "ground", type: "background", paint: { "background-color": "#f3f1ee" } },
      layer("houses", "fill", { "fill-color": "#e6e2dc", "fill-outline-color": "#d9d4cc", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 13.2, 0, 14.4, 1] }),
      layer("greens", "fill", { "fill-color": "#d9edd0" }),
      layer("streets", "line", { "line-color": "#dcd8d1", "line-width": wide(2.5, 17) }, round, "streets-edge"),
      layer("roads", "line", { "line-color": "#e6b95c", "line-width": wide(5.5, 30) }, round, "roads-edge"),
      layer("streets", "line", { "line-color": "#fff", "line-width": wide(1.8, 14.5) }, round),
      layer("roads", "line", { "line-color": "#fde3a7", "line-width": wide(4, 26) }, round),
      layer("park", "fill", { "fill-color": "#c5e6bb" }),
      layer("lake", "fill", { "fill-color": "#a3d3ee", "fill-outline-color": "#84bfe0" }),
      layer("paths", "line", { "line-color": "#f6faf1", "line-width": wide(1.5, 8) }, round),
      layer("trees", "circle", { "circle-color": "#9fd08f", "circle-opacity": 0.85, "circle-radius": ["interpolate", ["exponential", 1.8], ["zoom"], 13, ["*", 1.2, ["get", "r"]], 17, ["*", 11, ["get", "r"]]] }),
      layer("names", "symbol", { "text-color": ["case", ["has", "water"], "#2f7ba6", "#35703a"], "text-halo-color": "#fff", "text-halo-width": 1.6 }, { "text-field": ["get", "name"], "text-font": ["Anek Latin Variable"], "text-size": 14 }),
    ],
  };
}

const streetLoop = (...stops) => bend(stops.map(([i, j]) => at(i, j)), 14);
const LOOPS = () => [
  ["Loop by Sample Park", "Sample Park", bend([at(0, 0), at(0, 1), at(1, 1), at(1, 2), ...span(33, (n) => ring(200 + n * 10)), at(1, 3), at(0, 3), at(0, 2), at(-1, 2), at(-1, 1), at(-1, 0), at(0, 0)], 14), 0],
  ["Loop from here", null, streetLoop([0, 0], [-1, 0], [-2, 0], [-2, 1], [-2, 2], [-2, 3], [-1, 3], [-1, 4], [-1, 5], [0, 5], [1, 5], [1, 4], [0, 4], [0, 3], [0, 2], [0, 1], [0, 0]), 0],
  ["Loop from here", null, streetLoop([0, 0], [0, -1], [0, -2], [0, -3], [1, -3], [2, -3], [3, -3], [3, -2], [3, -1], [2, -1], [2, 0], [1, 0], [0, 0]), 27],
];

const HOME_AT = at(0, 0);
export const HOME = { lat: O[1] + HOME_AT[1] / 111320, lon: O[0] + HOME_AT[0] / 97800, accuracy: 8 };

export function sampleRoutes({ mode, minutes, slow }, lineLength) {
  const speed = ((mode === "jog" ? 8 : 4.8) * (slow ? 0.8 : 1) * 1000) / 60;
  const loops = LOOPS();
  size = 1;
  size = (speed * minutes) / lineLength(loops[0][2].map(p));
  return {
    style: neighbourhood(),
    routes: loops.map(([name, park, pts, main]) => {
      const line = pts.map(p);
      const distance = Math.round(lineLength(line));
      return { name, park, line, distance_m: distance, minutes: Math.round(distance / speed), main_road_pct: main };
    }),
  };
}

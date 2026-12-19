// A made-up neighbourhood for the preview: streets, blocks, a park and three loops. Not a real place.
const O = [77.2, 28.6];
let size = 1; // the neighbourhood grows or shrinks so the sample loop matches the minutes asked for
const p = (x, y) => [O[0] + (x * size) / 97800, O[1] + (y * size) / 111320];
const poly = (pts) => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...pts, pts[0]].map(([x, y]) => p(x, y))] } });
const way = (pts) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts.map(([x, y]) => p(x, y)) } });
const all = (features) => ({ type: "FeatureCollection", features });

function neighbourhood() {
  const lanes = [];
  for (let i = -7; i <= 7; i++) {
    lanes.push(way([[-1400, i * 150 + 18 * Math.sin(i)], [0, i * 150], [1400, i * 150 - 30 * Math.sin(i * 2)]]));
    lanes.push(way([[i * 190 + 20 * Math.sin(i * 3), -1100], [i * 190, 0], [i * 190 - 25 * Math.cos(i), 1100]]));
  }
  const park = [[200, 170], [330, 150], [560, 165], [740, 190], [760, 330], [735, 560], [600, 595], [380, 590], [215, 580], [190, 400]];
  const lake = [[430, 330], [520, 310], [590, 350], [570, 430], [480, 450], [415, 405]];
  const roads = [way([[-1400, -560], [0, -520], [1400, -470]]), way([[-620, -1100], [-590, 0], [-640, 1100]])];
  const paths = [way([[200, 300], [300, 250], [450, 230], [620, 250], [690, 360], [650, 500], [480, 530], [310, 500], [250, 400], [300, 250]])];

  const source = (data) => ({ type: "geojson", data });
  const layer = (id, type, paint) => ({ id, type, source: id, paint });
  return {
    version: 8,
    sources: { park: source(all([poly(park)])), lake: source(all([poly(lake)])), lanes: source(all(lanes)), roads: source(all(roads)), paths: source(all(paths)) },
    layers: [
      { id: "ground", type: "background", paint: { "background-color": "#f1efec" } },
      layer("lanes", "line", { "line-color": "#fff", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 3, 17, 14] }),
      layer("roads", "line", { "line-color": "#fbd98b", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 7, 17, 26] }),
      layer("park", "fill", { "fill-color": "#c9e8c2" }),
      layer("lake", "fill", { "fill-color": "#a9d7ee" }),
      layer("paths", "line", { "line-color": "#f7fbf3", "line-width": 3 }),
    ],
  };
}

const LOOPS = [
  ["Loop by Sample Park", "Sample Park", [[0, 0], [0, 150], [190, 150], [200, 300], [300, 250], [450, 230], [620, 250], [690, 360], [650, 500], [480, 530], [310, 500], [215, 580], [190, 450], [0, 450], [0, 300], [-190, 300], [-190, 0], [0, 0]], 0],
  ["Loop from here", null, [[0, 0], [-380, 0], [-380, 450], [-190, 450], [-190, 750], [190, 750], [190, 300], [0, 300], [0, 0]], 0],
  ["Loop from here", null, [[0, 0], [0, -520], [570, -500], [570, -150], [190, -150], [190, 0], [0, 0]], 34],
];

export const HOME = { lat: O[1], lon: O[0], accuracy: 8 };

export function sampleRoutes({ mode, minutes, slow }, metres) {
  const speed = ((mode === "jog" ? 8 : 4.8) * (slow ? 0.8 : 1) * 1000) / 60;
  size = (speed * minutes) / 2820; // the park loop is 2,820 m long at size 1
  return {
    style: neighbourhood(),
    routes: LOOPS.map(([name, parkName, pts, main]) => {
      const line = pts.map(([x, y]) => p(x, y));
      const distance = Math.round(line.reduce((s, q, k) => (k ? s + metres(line[k - 1], q) : 0), 0));
      return { name, park: parkName, line, distance_m: distance, minutes: Math.round(distance / speed), main_road_pct: main };
    }),
  };
}

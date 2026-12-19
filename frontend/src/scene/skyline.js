// Draws the city once, as four greyscale strips stacked in one image:
// far towers, apartment blocks, nearby rooftops, and lit windows.
// The shader then colours each strip and buries it in smog.
const W = 4096;
const H = 512;

function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

// What makes each city's skyline its own. Landmarks are simple silhouettes, drawn around x = 2560,
// which is the part of the strip that stays in view beside the text and on phones.
const minaret = ({ box, dome }, x, h, w = 14) => {
  box(x - w / 2, w, h);
  box(x - w, w * 2, h * 0.62 + 5);
  box(x - w / 2, w, h * 0.62);
  dome(x, h, w * 0.62, 1.1);
};
const chimney = ({ poly }, x, h) => {
  poly([[x - 13, 0], [x - 8, h], [x + 8, h], [x + 13, 0]]);
};
const clockTower = ({ g, box, poly }, x) => {
  box(x - 34, 68, 250);
  box(x - 41, 82, 262);
  box(x - 28, 56, 318);
  poly([[x - 36, 318], [x, 392], [x + 36, 318]]);
  box(x - 2, 4, 420);
  g.save();
  g.fillStyle = "#000"; // the clock face is a hole, so the sky shows through
  g.beginPath();
  g.arc(x, -224, 19, 0, 7);
  g.fill();
  g.restore();
  g.fillRect(x - 1.5, -238, 3, 15);
  g.fillRect(x, -225.500, 11, 3);
};
const towers = ({ box, poly, g }, list) => {
  for (const [x, w, h, top] of list) {
    box(x, w, h);
    if (top === "slope") poly([[x, h], [x, h + w * 0.7], [x + w, h]]);
    if (top === "curve") {
      g.beginPath();
      g.ellipse(x + w / 2, -h, w / 2, w * 0.55, 0, Math.PI, 0);
      g.fill();
    }
    if (top === "mast") box(x + w / 2 - 2, 4, h + 60);
  }
};

const CITY = {
  other: { far: [110, 280], mid: 212, trees: 1, clear: [], draw() {} },
  Delhi: {
    far: [110, 280], mid: 212, trees: 1, gate: true, clear: [[2130, 2420], [2640, 2800]],
    draw({ g, box, poly, dome }) {
      const q = 2722; // a tall tapering stone tower with balconies
      const levels = [[0, 34], [150, 27], [236, 21], [306, 16], [362, 12], [404, 9]];
      for (let i = 0; i < levels.length - 1; i++) {
        const [y0, w0] = levels[i];
        const [y1, w1] = levels[i + 1];
        poly([[q - w0, y0], [q - w1 - 1, y1], [q + w1 + 1, y1], [q + w0, y0]]);
        g.fillRect(q - w1 - 7, -y1 - 5, (w1 + 7) * 2, 8);
      }
      dome(q, 408, 8, 1);
      box(2168, 214, 118);
      box(2222, 106, 158);
      dome(2275, 158, 50, 1.15);
      dome(2190, 118, 15, 1);
      dome(2360, 118, 15, 1);
    },
  },
  Noida: {
    far: [150, 330], mid: 240, trees: 0.8, clear: [[2380, 2760]],
    draw: (t) => towers(t, [[2400, 66, 350, "slope"], [2478, 52, 290, ""], [2544, 70, 410, "mast"], [2626, 60, 330, ""], [2698, 56, 376, "slope"]]),
  },
  Gurugram: {
    far: [170, 350], mid: 250, trees: 0.7, clear: [[2340, 2800]],
    draw: (t) => towers(t, [[2350, 72, 330, "curve"], [2434, 58, 420, "mast"], [2504, 84, 296, "curve"], [2600, 62, 386, "slope"], [2674, 62, 386, ""], [2748, 52, 320, "curve"]]),
  },
  Lucknow: {
    far: [80, 180], mid: 170, trees: 1.2, clear: [[2260, 2900]],
    draw(t) {
      const { g, box, dome } = t;
      const x = 2600; // a huge ornate gateway: one tall arch inside another, crowned with small turrets
      g.beginPath();
      g.moveTo(x - 118, 2);
      g.lineTo(x - 118, -170);
      g.bezierCurveTo(x - 118, -300, x - 46, -318, x, -350);
      g.bezierCurveTo(x + 46, -318, x + 118, -300, x + 118, -170);
      g.lineTo(x + 118, 2);
      g.lineTo(x + 62, 2);
      g.lineTo(x + 62, -130);
      g.bezierCurveTo(x + 62, -196, x + 24, -206, x, -232);
      g.bezierCurveTo(x - 24, -206, x - 62, -196, x - 62, -130);
      g.lineTo(x - 62, 2);
      g.closePath();
      g.fill();
      dome(x, 340, 17, 1.2);
      for (const dx of [-104, -78, -50, 50, 78, 104]) dome(x + dx, 352 - Math.abs(dx) * 1.05, 8, 1.2);
      minaret(t, x - 150, 236, 18);
      minaret(t, x + 150, 236, 18);
      box(2280, 150, 120);
      for (const dx of [2296, 2355, 2414]) dome(dx, 120, 20, 1.1);
    },
  },
  Kanpur: {
    far: [70, 170], mid: 170, trees: 0.8, clear: [[2340, 2860]],
    draw(t) {
      chimney(t, 2420, 360);
      chimney(t, 2500, 400);
      chimney(t, 2580, 330);
      const { box, poly } = t;
      box(2400, 260, 110);
      for (let i = 0; i < 5; i++) poly([[2650 + i * 38, 100], [2650 + i * 38, 148], [2688 + i * 38, 118], [2688 + i * 38, 100]]); // saw-tooth mill roof
      box(2650, 190, 112);
    },
  },
  Patna: {
    far: [70, 170], mid: 160, trees: 1.2, clear: [[2280, 2960]],
    draw({ g, box }) {
      const x = 2520; // a giant beehive-shaped granary with a stair curling up its side
      g.beginPath();
      g.moveTo(x - 138, 2);
      g.bezierCurveTo(x - 132, -190, x - 62, -292, x, -300);
      g.bezierCurveTo(x + 62, -292, x + 132, -190, x + 138, 2);
      g.fill();
      box(x - 13, 26, 318);
      box(x - 152, 304, 20);
      g.save();
      g.strokeStyle = "#555";
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(x + 122, -44);
      g.quadraticCurveTo(x + 60, -190, x + 6, -290);
      g.stroke();
      g.restore();
      for (let i = 0; i < 6; i++) box(2700 + i * 62, 12, 92); // the long river bridge
      box(2676, 340, 100);
    },
  },
  Jaipur: {
    far: [60, 130], mid: 150, trees: 0.8, hills: 250, clear: [[2340, 2900]],
    draw({ g, box, dome }) {
      const x = 2600; // a honeycomb palace front, stepping up to a crown of small domes
      const tiers = [[190, 90], [160, 150], [124, 204], [84, 252], [46, 294]];
      for (const [half, h] of tiers) {
        box(x - half, half * 2, h);
        for (let dx = -half + 10; dx <= half - 8; dx += 30) dome(x + dx, h, 9, 1.2);
      }
      g.save();
      g.fillStyle = "#3a3a3a"; // rows of little windows
      for (const [half, h] of tiers) for (let dx = -half + 8; dx < half - 8; dx += 15) g.fillRect(x + dx, -h + 12, 6, 18);
      g.restore();
    },
  },
  Chandigarh: {
    far: [50, 110], mid: 130, trees: 2.4, hills: 300, clear: [[2380, 2820]],
    draw({ g, box }) {
      for (let i = 0; i < 9; i++) box(2410 + i * 40, 12, 120); // a long modernist block on slim columns
      g.beginPath();
      g.moveTo(2390, -118);
      g.lineTo(2390, -150);
      g.quadraticCurveTo(2580, -126, 2770, -172);
      g.lineTo(2770, -118);
      g.fill();
      box(2400, 350, 58);
    },
  },
  Amritsar: {
    far: [60, 140], mid: 140, trees: 1, clear: [[2340, 2880]],
    draw(t) {
      const { box, dome } = t;
      const x = 2580; // a two-storey shrine with a broad ribbed dome and corner kiosks
      box(x - 96, 192, 112);
      box(x - 104, 208, 120);
      box(x - 74, 148, 168);
      box(x - 80, 160, 174);
      dome(x, 174, 54, 1.0);
      for (const dx of [-70, 70]) dome(x + dx, 174, 13, 1.2);
      for (const dx of [-96, 96]) dome(x + dx, 120, 13, 1.2);
      for (const dx of [-40, 40]) dome(x + dx, 174, 8, 1.2);
      box(2420, 360, 26);
      minaret(t, 2790, 270, 22);
    },
  },
  Ludhiana: {
    far: [80, 190], mid: 180, trees: 0.9, clear: [[2380, 2820]],
    draw(t) {
      clockTower(t, 2560);
      chimney(t, 2700, 330);
      chimney(t, 2770, 290);
      t.box(2660, 160, 96);
    },
  },
};

export function drawSkyline(scale = 1, cityName = "") {
  const city = CITY[cityName] || CITY.other;
  const canvas = document.createElement("canvas");
  canvas.width = W * scale;
  canvas.height = H * 4 * scale;
  const g = canvas.getContext("2d");
  g.scale(scale, scale);
  g.fillStyle = "#000";
  g.fillRect(0, 0, W, H * 4);
  g.fillStyle = "#fff";
  g.strokeStyle = "#fff";

  const strip = (index, draw) => {
    g.save();
    g.beginPath();
    g.rect(0, index * H, W, H);
    g.clip();
    g.translate(0, (index + 1) * H); // y = 0 is the ground, up is negative
    draw();
    g.restore();
  };
  const windows = [];
  const box = (x, w, h) => g.fillRect(x, -h, w, h + 2);
  const poly = (points) => {
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x, -y) : g.moveTo(x, -y)));
    g.closePath();
    g.fill();
  };
  const dome = (cx, base, r, stretch = 1.1) => {
    g.beginPath();
    g.moveTo(cx - r, -base);
    g.bezierCurveTo(cx - r * 1.18, -base - r * 0.75 * stretch, cx - r * 0.5, -base - r * 1.12 * stretch, cx, -base - r * 1.42 * stretch);
    g.bezierCurveTo(cx + r * 0.5, -base - r * 1.12 * stretch, cx + r * 1.18, -base - r * 0.75 * stretch, cx + r, -base);
    g.fill();
    g.fillRect(cx - 1.5, -base - r * 1.42 * stretch - r * 0.35, 3, r * 0.4);
  };

  // Far: hazy towers, a tall stone minaret and a domed tomb
  strip(0, () => {
    const r = seeded(11);
    if (city.hills) {
      g.globalAlpha = 0.6; // further away than the buildings
      g.beginPath();
      g.moveTo(0, 2);
      for (let x = 0; x <= W; x += 16) {
        const t = (x / W) * Math.PI * 2;
        g.lineTo(x, -city.hills * (0.62 + 0.2 * Math.sin(t * 3 + 1) + 0.12 * Math.sin(t * 7) + 0.06 * Math.sin(t * 17)));
      }
      g.lineTo(W, 2);
      g.fill();
      g.globalAlpha = 1;
    }
    const [low, high] = city.far;
    for (let x = -20; x < W; ) {
      const w = 34 + r() * 74;
      const open = city.clear.some(([from, to]) => x + w > from && x < to);
      const h = open ? 40 + r() * 34 : low + r() * (high - low);
      box(x, w, h);
      if (!open && r() > 0.72) box(x + w / 2 - 1.5, 3, h + 34);
      x += w + (r() > 0.6 ? r() * 26 : 0);
    }
    city.draw({ g, box, poly, dome });
  });

  // Middle: apartment blocks with stair towers, water tanks and a big arch
  strip(1, () => {
    const r = seeded(29);
    for (let x = -30; x < W; ) {
      const w = 80 + r() * 120;
      const landmark = city.gate && x > 1840 && x < 2060;
      const h = landmark ? 58 : 60 + r() * (city.mid - 60);
      box(x, w, h);
      if (!landmark) {
        box(x + w * (0.1 + r() * 0.5), 24 + r() * 22, h + 18 + r() * 12);
        if (r() > 0.45) {
          const tx = x + w * (0.1 + r() * 0.65);
          box(tx, 22, h + 8);
          g.beginPath();
          g.roundRect(tx - 2, -h - 32, 26, 26, 5);
          g.fill();
        }
        for (let wy = 26; wy < h - 14; wy += 21)
          for (let wx = x + 12; wx < x + w - 14; wx += 19) if (r() > 0.62) windows.push([wx, wy, 7, 10, 0.35 + r() * 0.65]);
      }
      x += w + (r() > 0.55 ? 5 + r() * 24 : 0);
    }
    if (city.gate) {
      const a = 1962;
      g.beginPath();
      g.rect(a - 66, -190, 132, 190);
      g.rect(a - 74, -204, 148, 12);
      g.rect(a - 54, -218, 108, 14);
      g.rect(a - 34, -230, 68, 12);
      g.moveTo(a - 27, 2);
      g.lineTo(a - 27, -112);
      g.arc(a, -112, 27, Math.PI, 0);
      g.lineTo(a + 27, 2);
      g.closePath();
      g.fill("evenodd");
    }
  });

  // Near: rooftops, round plastic water tanks, dishes, trees, poles and wires
  strip(2, () => {
    const r = seeded(53);
    const tree = (cx, size) => {
      box(cx - 4, 8, size * 0.9);
      for (let i = 0; i < 16; i++) {
        const angle = r() * Math.PI * 2;
        const d = r() * size * 0.52;
        g.beginPath();
        g.arc(cx + Math.cos(angle) * d * 1.25, -size - Math.sin(angle) * d * 0.75, size * (0.2 + r() * 0.18), 0, 7);
        g.fill();
      }
    };
    for (let x = -40; x < W; ) {
      const w = 150 + r() * 190;
      const h = 34 + r() * 56;
      box(x, w, h);
      box(x - 5, w + 10, h + 4);
      g.fillRect(x - 5, -h - 10, w + 10, 7);
      if (r() > 0.35) {
        const tx = x + 18 + r() * (w - 90);
        box(tx, 44, h + 14);
        g.beginPath();
        g.roundRect(tx + 3, -h - 48, 38, 37, 8);
        g.fill();
        g.fillRect(tx + 14, -h - 54, 16, 8);
      }
      if (r() > 0.6) {
        const dx = x + w * 0.72;
        box(dx, 3, h + 26);
        g.beginPath();
        g.ellipse(dx + 5, -h - 30, 13, 7, -0.7, 0, 7);
        g.fill();
      }
      for (let wx = x + 22; wx < x + w - 28; wx += 42) if (h > 50 && r() > 0.55) windows.push([wx, 18, 15, 19, 1]);
      x += w + r() * 34;
    }
    for (let x = 90; x < W; x += (250 + r() * 420) / city.trees) tree(x, 62 + r() * 42);
    g.lineWidth = 2;
    for (let x = 60; x < W; x += 440) {
      box(x - 3, 6, 176);
      g.fillRect(x - 26, -168, 52, 4);
      g.fillRect(x - 20, -152, 40, 4);
      for (const [dx, dy] of [[-22, 170], [22, 170], [16, 154]]) {
        g.beginPath();
        g.moveTo(x + dx, -dy);
        g.quadraticCurveTo(x + dx + 220, -dy + 44, x + dx + 440, -dy);
        g.stroke();
      }
    }
  });

  strip(3, () => {
    for (const [x, y, w, h, level] of windows) {
      g.globalAlpha = level;
      g.fillRect(x, -y - h, w, h);
    }
    g.globalAlpha = 1;
  });
  return canvas;
}

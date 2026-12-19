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

export function drawSkyline(scale = 1) {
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
    for (let x = -20; x < W; ) {
      const w = 34 + r() * 74;
      const nearLandmark = (x > 2130 && x < 2420) || (x > 2640 && x < 2800);
      const h = nearLandmark ? 60 + r() * 40 : 110 + r() * 170;
      box(x, w, h);
      if (!nearLandmark && r() > 0.72) box(x + w / 2 - 1.5, 3, h + 34);
      x += w + (r() > 0.6 ? r() * 26 : 0);
    }
    const q = 2722;
    const levels = [[0, 34], [150, 27], [236, 21], [306, 16], [362, 12], [404, 9]];
    for (let i = 0; i < levels.length - 1; i++) {
      const [y0, w0] = levels[i];
      const [y1, w1] = levels[i + 1];
      poly([[q - w0, y0], [q - w1 - 1, y1], [q + w1 + 1, y1], [q + w0, y0]]);
      box(q - w1 - 7, 0, 0);
      g.fillRect(q - w1 - 7, -y1 - 5, (w1 + 7) * 2, 8);
    }
    dome(q, 408, 8, 1);
    box(2168, 214, 118);
    box(2222, 106, 158);
    dome(2275, 158, 50, 1.15);
    dome(2190, 118, 15, 1);
    dome(2360, 118, 15, 1);
  });

  // Middle: apartment blocks with stair towers, water tanks and a big arch
  strip(1, () => {
    const r = seeded(29);
    for (let x = -30; x < W; ) {
      const w = 80 + r() * 120;
      const landmark = x > 1840 && x < 2060;
      const h = landmark ? 58 : 84 + r() * 128;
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
    for (let x = 90; x < W; x += 250 + r() * 420) tree(x, 62 + r() * 42);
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

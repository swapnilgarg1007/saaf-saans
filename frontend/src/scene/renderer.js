import { drawSkyline } from "./skyline.js";

const VERTEX = "attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }";

const FRAGMENT = `
precision highp float;
uniform vec2 uRes;
uniform float uTime, uSmog, uNight, uStrip, uShift, uDisc;
uniform vec3 uTop, uHorizon, uSmogColor, uSunColor, uSun; // uSun: x, y, strength
uniform sampler2D uCity;

float hash(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}
float city(float strip, float x, float y){
  if (y <= 0.0) return 1.0;
  if (y >= 0.995) return 0.0;
  return texture2D(uCity, vec2(fract(x), 1.0 - (strip + 1.0 - y) / 4.0)).r;
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  float aspect = uRes.x / uRes.y;
  vec2 q = vec2((uv.x - 0.5) * aspect, uv.y);

  vec3 col = mix(uHorizon, uTop, smoothstep(0.12, 0.95, uv.y));
  vec2 sun = vec2((uSun.x - 0.5) * aspect, uSun.y);
  float d = distance(q, sun);
  col += uSunColor * uSun.z * (0.38 * exp(-d * 4.2) * (1.0 - 0.35 * uSmog));
  col = mix(col, uSunColor, smoothstep(0.052, 0.047, d) * uSun.z * uDisc * mix(1.0, 0.72, uSmog));

  // Smog is a layer near the ground with a ragged top
  float drift = fbm(vec2(q.x * 1.5 - uTime * 0.018, uv.y * 3.2));
  float ceiling = mix(0.30, 1.05, uSmog);
  float layer = smoothstep(ceiling + 0.25, ceiling - 0.42, uv.y + (drift - 0.5) * 0.34);
  col = mix(col, uSmogColor, layer * uSmog * 0.78);

  float x = 0.5 + uShift + q.x / (uStrip * 8.0);
  vec3 dark = mix(vec3(0.115, 0.175, 0.225), vec3(0.030, 0.050, 0.078), uNight);
  vec3 air = mix(uHorizon, uSmogColor, 0.25 + 0.75 * uSmog);

  float lights = city(3.0, x * 1.0, (uv.y - 0.045) / uStrip);
  float far = city(0.0, x * 0.92 + 0.04, (uv.y - 0.085) / uStrip);
  col = mix(col, mix(dark, air, mix(0.52, 0.95, uSmog)), far * mix(0.94, 0.46, uSmog));

  float fogA = fbm(vec2(q.x * 2.3 - uTime * 0.030, uv.y * 5.0 + 3.0));
  col = mix(col, air, smoothstep(0.62, 0.0, uv.y) * uSmog * smoothstep(0.18, 0.78, fogA) * 0.85);

  float mid = city(1.0, x, (uv.y - 0.045) / uStrip);
  col = mix(col, mix(dark, air, mix(0.26, 0.90, uSmog)), mid);
  vec3 lamp = vec3(1.0, 0.78, 0.46);
  col += lamp * lights * mid * uNight * mix(1.0, 0.60, uSmog);

  float fogB = fbm(vec2(q.x * 3.1 - uTime * 0.045 + 9.0, uv.y * 7.0));
  col = mix(col, air, smoothstep(0.42, 0.0, uv.y) * uSmog * smoothstep(0.22, 0.80, fogB) * 0.80);

  float near = city(2.0, x * 1.25 - 0.1, uv.y / uStrip);
  col = mix(col, mix(dark * 0.72, air, 0.04 + 0.40 * uSmog), near);
  float fogC = fbm(vec2(q.x * 2.0 - uTime * 0.06 + 4.0, uv.y * 4.0 + 8.0));
  col = mix(col, air, uSmog * (0.10 + 0.22 * smoothstep(0.3, 0.8, fogC)) * smoothstep(0.8, 0.0, uv.y));

  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 110.0;
  gl_FragColor = vec4(col, 1.0);
}`;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

// hour, sky top, horizon, smog colour, sun strength, night
const SKY = [
  [0, "#0c1725", "#26313c", "#4b4a48", 0, 1],
  [5, "#101d2d", "#2f3a45", "#4f4d4b", 0, 1],
  [6.3, "#33475a", "#8d8580", "#77716c", 0.3, 0.75],
  [7.5, "#4b6377", "#c0aa95", "#958c82", 0.85, 0.12],
  [10, "#2f6488", "#b3c6cf", "#99988f", 0.9, 0],
  [13, "#1f6392", "#a9cbdc", "#9aa09e", 0.95, 0],
  [15.5, "#235f8c", "#b4cdd8", "#9b9d98", 0.95, 0],
  [17, "#3a5672", "#d8ae88", "#988a7d", 0.9, 0.1],
  [18.2, "#2b3a52", "#93766f", "#6c6260", 0.15, 0.7],
  [19.5, "#111d2c", "#333c47", "#54504e", 0, 1],
  [24, "#0c1725", "#26313c", "#4b4a48", 0, 1],
].map(([h, top, horizon, smog, sun, night]) => ({ h, v: [...rgb(top), ...rgb(horizon), ...rgb(smog), sun, night] }));

function skyAt(hour) {
  const i = Math.max(1, SKY.findIndex((k) => k.h >= hour));
  const a = SKY[i - 1];
  const b = SKY[i];
  const t = (hour - a.h) / (b.h - a.h);
  return a.v.map((v, k) => v + (b.v[k] - v) * t);
}

/** PM2.5 to how thick the smog looks, 0 to 1. Only for the picture, never for advice. */
export function smogLevel(pm) {
  const x = Math.max(0, (pm - 22) / 66);
  return 1 - Math.exp(-1.65 * x ** 1.45);
}

const css = (c, alpha = 1) => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")} / ${alpha})`;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** The same city and colours on a plain 2D canvas, redrawn only when the time changes. */
function createFlatScene(canvas, city) {
  const g = canvas.getContext("2d");
  if (!g) return null;
  const makeArt = (name) => {
    const made = drawSkyline(0.5, name);
    const c = made.getContext("2d");
    const pixels = c.getImageData(0, 0, made.width, made.height);
    for (let i = 0; i < pixels.data.length; i += 4) pixels.data[i + 3] = pixels.data[i]; // white on black -> a mask
    c.putImageData(pixels, 0, 0);
    return made;
  };
  let art = makeArt(city);
  const strip = art.height / 4;
  const layer = document.createElement("canvas");
  layer.width = art.width;
  layer.height = strip;
  const paint = layer.getContext("2d");
  const state = { minutes: 420, smog: 0.7 };
  let frame = 0;

  const draw = () => {
    frame = 0;
    const w = (canvas.width = canvas.clientWidth);
    const h = (canvas.height = canvas.clientHeight);
    if (!w || !h) return;
    const v = skyAt(Math.min(24, state.minutes / 60));
    const { smog } = state;
    const night = v[10];
    const horizon = v.slice(3, 6);
    const haze = v.slice(6, 9);
    const air = mix(horizon, haze, 0.25 + 0.75 * smog);
    const dark = mix([0.115, 0.175, 0.225], [0.03, 0.05, 0.078], night);
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0.05, css(v.slice(0, 3)));
    sky.addColorStop(0.85, css(mix(horizon, haze, smog * 0.8)));
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    const tall = h * (w < 700 ? 0.42 : 0.56);
    const wide = tall * 8;
    const paintStrip = (index, color, lift, zoom = 1) => {
      paint.globalCompositeOperation = "source-over";
      paint.clearRect(0, 0, layer.width, strip);
      paint.drawImage(art, 0, index * strip, art.width, strip, 0, 0, art.width, strip);
      paint.globalCompositeOperation = "source-in";
      paint.fillStyle = color;
      paint.fillRect(0, 0, layer.width, strip);
      g.drawImage(layer, w / 2 - (wide / zoom) * (w < 700 ? 0.625 : 0.5), h - tall - h * lift, wide / zoom, tall);
      if (lift && index !== 3) {
        g.fillStyle = color;
        g.fillRect(0, h - h * lift - 1, w, h * lift + 1);
      }
    };
    const fog = (from, strength) => {
      const bank = g.createLinearGradient(0, h * from, 0, h);
      bank.addColorStop(0, css(air, 0));
      bank.addColorStop(1, css(air, strength * smog));
      g.fillStyle = bank;
      g.fillRect(0, h * from, w, h);
    };
    paintStrip(0, css(mix(dark, air, 0.52 + 0.43 * smog)), 0.085);
    fog(0.4, 0.8);
    paintStrip(1, css(mix(dark, air, 0.26 + 0.58 * smog)), 0.045);
    if (night > 0.2) paintStrip(3, css([1, 0.78, 0.46], night * 0.8), 0.045);
    fog(0.6, 0.6);
    paintStrip(2, css(mix(dark.map((c) => c * 0.72), air, 0.04 + 0.36 * smog)), 0);
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  const sized = new ResizeObserver(schedule);
  sized.observe(canvas);
  schedule();
  return {
    setCity(name) {
      art = makeArt(name);
      schedule();
    },
    set(minutes, pm) {
      state.minutes = minutes;
      state.smog = smogLevel(pm);
      schedule();
    },
    destroy() {
      cancelAnimationFrame(frame);
      frame = -1;
      sized.disconnect();
    },
  };
}

/** Returns { set, setCity, destroy }. Without WebGL it draws a simpler, still city instead. */
export function createScene(canvas, { still, city }) {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (!gl) return createFlatScene(canvas, city);
  const compile = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  const scale = gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 4096 && window.innerWidth > 700 ? 1 : 0.5;
  const loadCity = (name) => {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, drawSkyline(scale, name));
    gl.generateMipmap(gl.TEXTURE_2D);
  };
  loadCity(city);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);

  const at = {};
  for (const name of ["uRes", "uTime", "uSmog", "uNight", "uStrip", "uShift", "uDisc", "uTop", "uHorizon", "uSmogColor", "uSunColor", "uSun"])
    at[name] = gl.getUniformLocation(program, name);

  const target = { minutes: 420, smog: 0.7 };
  const now = { ...target };
  let frame = 0;
  let last = 0;
  let visible = true;
  let first = true;
  let nextCity = null;

  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.round(canvas.clientWidth * ratio);
    const h = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  };

  const draw = (ms) => {
    resize();
    const hour = now.minutes / 60;
    const v = skyAt(Math.min(24, Math.max(0, hour)));
    const day = (hour - 6.4) / 11.2; // sunrise about 6:50, sunset about 17:30
    gl.uniform2f(at.uRes, canvas.width, canvas.height);
    gl.uniform1f(at.uTime, still ? 0 : ms / 1000);
    gl.uniform1f(at.uSmog, now.smog);
    gl.uniform1f(at.uNight, v[10]);
    gl.uniform1f(at.uStrip, canvas.clientWidth < 700 ? 0.42 : 0.56);
    gl.uniform1f(at.uShift, canvas.clientWidth < 700 ? 0.125 : 0);
    gl.uniform1f(at.uDisc, canvas.clientWidth < 860 ? 0 : 1); // on narrow screens the disc would sit behind text
    gl.uniform3f(at.uTop, v[0], v[1], v[2]);
    gl.uniform3f(at.uHorizon, v[3], v[4], v[5]);
    gl.uniform3f(at.uSmogColor, v[6], v[7], v[8]);
    const noon = Math.sin(Math.PI * Math.min(1, Math.max(0, day)));
    gl.uniform3f(at.uSunColor, 1, 0.66 + 0.3 * noon, 0.4 + 0.5 * noon);
    gl.uniform3f(at.uSun, 0.46 + day * 0.42, 0.36 + noon * 0.2, v[9]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const tick = (ms) => {
    frame = 0;
    const gap = ms - last;
    if (gap >= 30 || first) {
      last = ms;
      const ease = still || first ? 1 : 1 - Math.exp(-gap / 130);
      first = false;
      now.minutes += (target.minutes - now.minutes) * ease;
      // A new city rolls in behind a bank of smog: thicken, swap the skyline, clear again.
      now.smog += ((nextCity === null ? target.smog : 1.12) - now.smog) * ease;
      if (nextCity !== null && (now.smog > 1.06 || still)) {
        loadCity(nextCity);
        nextCity = null;
        if (still) now.smog = target.smog;
      }
      draw(ms);
    }
    if (!still) schedule();
  };
  const schedule = () => {
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(tick);
  };

  const onVisible = () => schedule();
  const seen = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    schedule();
  });
  seen.observe(canvas);
  const sized = new ResizeObserver(schedule);
  sized.observe(canvas);
  document.addEventListener("visibilitychange", onVisible);
  schedule();

  return {
    setCity(name) {
      nextCity = name;
      schedule();
    },
    set(minutes, pm) {
      target.minutes = minutes;
      target.smog = smogLevel(pm);
      schedule();
    },
    destroy() {
      cancelAnimationFrame(frame);
      frame = -1;
      seen.disconnect();
      sized.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
    },
  };
}

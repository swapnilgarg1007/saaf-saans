import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { still } from "../lib/myRoute.js";
import { along, lineLength, metres } from "../lib/track.js";

const RED = "#f4412f";
const PLAIN = { version: 8, sources: {}, layers: [{ id: "ground", type: "background", paint: { "background-color": "#f1efec" } }] };
const feature = (line) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line.length > 1 ? line : [] } });
const wide = (a, b) => ["interpolate", ["linear"], ["zoom"], 13, a, 17, b];

/** A small white chevron, repeated along the line to show which way to go. */
function chevron() {
  const c = document.createElement("canvas");
  c.width = c.height = 24;
  const g = c.getContext("2d");
  g.strokeStyle = "#fff";
  g.lineWidth = 4.5;
  g.lineCap = g.lineJoin = "round";
  g.beginPath();
  g.moveTo(8, 5);
  g.lineTo(16, 12);
  g.lineTo(8, 19);
  g.stroke();
  return g.getImageData(0, 0, 24, 24);
}

function addRoute(m) {
  const round = { "line-cap": "round", "line-join": "round" };
  const labels = m.getStyle().layers.find((l) => l.type === "symbol")?.id; // street names stay readable on top
  m.addImage("chevron", chevron(), { pixelRatio: 2 });
  m.addSource("route", { type: "geojson", data: feature([]) });
  m.addSource("trail", { type: "geojson", data: feature([]) });
  m.addLayer({ id: "route-edge", type: "line", source: "route", layout: round, paint: { "line-color": "#fff", "line-width": wide(8, 15) } }, labels);
  m.addLayer({ id: "route", type: "line", source: "route", layout: round, paint: { "line-color": RED, "line-width": wide(4.5, 9) } }, labels);
  m.addLayer({ id: "trail", type: "line", source: "trail", layout: round, paint: { "line-color": RED, "line-width": wide(5, 10) } }, labels);
  m.addLayer({ id: "route-way", type: "symbol", source: "route", layout: { "symbol-placement": "line", "symbol-spacing": 70, "icon-image": "chevron", "icon-allow-overlap": true } }, labels);
}

function pin(className, text = "") {
  const el = document.createElement("div");
  el.className = className;
  el.textContent = text;
  return el;
}

/** The Amazon Location map with one route on it, and a blue dot for the person. Loaded only when a route is found. */
export default function RouteMap({ mapStyle, line, me, trail, walking }) {
  const box = useRef(null);
  const map = useRef(null);
  const ready = useRef(false);
  const dot = useRef(null);
  const now = useRef({});
  const held = useRef(false); // a finger is on the map, so a new GPS reading must not pull it away
  const [away, setAway] = useState(false); // the person moved the map, so it stops following until they ask
  now.current = { line, trail, walking };

  const showAll = (duration = 600) => {
    const m = map.current;
    if (!m) return;
    const route = now.current.line;
    const bounds = route.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(route[0], route[0]));
    const { clientWidth: w, clientHeight: h } = m.getContainer();
    const pad = Math.round(Math.min(w, h) * 0.12);
    m.fitBounds(bounds, { padding: { top: pad, bottom: pad + 8, left: pad, right: pad }, duration: still() ? 0 : duration, maxZoom: 17 });
  };

  useEffect(() => {
    const m = new maplibregl.Map({
      container: box.current, style: mapStyle, center: now.current.line[0], zoom: 14, attributionControl: { compact: true },
      cooperativeGestures: true, // one finger scrolls the page, two move the map
      pitchWithRotate: false, dragRotate: false, touchPitch: false,
    });
    map.current = m;
    ready.current = false;
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    m.on("style.load", () => {
      addRoute(m);
      ready.current = true;
      m.fire("route-ready");
    });
    // The route is still useful if the map behind it can't load.
    m.on("error", () => !ready.current && m.setStyle(PLAIN));
    const hold = () => (held.current = true);
    const letGo = () => (held.current = false);
    box.current.addEventListener("pointerdown", hold);
    window.addEventListener("pointerup", letGo);
    window.addEventListener("pointercancel", letGo);
    const moved = (e) => e.originalEvent && setAway(true);
    m.on("dragstart", moved);
    m.on("zoomstart", moved);
    m.on("resize", () => !now.current.walking && showAll(0)); // turning the phone
    return () => {
      window.removeEventListener("pointerup", letGo);
      window.removeEventListener("pointercancel", letGo);
      map.current = null;
      dot.current = null;
      m.remove();
    };
  }, [mapStyle]);

  // Draw the route from start to finish, once for each route, with a mark at every kilometre.
  useEffect(() => {
    const m = map.current;
    if (!m) return undefined;
    let frame = 0;
    const marks = [];
    const total = lineLength(line);
    const mark = (el, at) => marks.push(new maplibregl.Marker({ element: el }).setLngLat(at).addTo(m));
    const draw = () => {
      showAll(0);
      mark(pin("pin-start"), line[0]);
      const began = performance.now();
      let km = 1;
      const step = (time) => {
        const k = still() ? 1 : Math.min(1, (time - began) / 1400);
        const reach = total * (1 - (1 - k) ** 3);
        let gone = 0;
        const part = [line[0]];
        for (let i = 1; i < line.length && gone < reach; i++) {
          gone += metres(line[i - 1], line[i]);
          part.push(gone <= reach ? line[i] : along(line, reach));
        }
        m.getSource("route")?.setData(feature(k === 1 ? line : part));
        for (; km * 1000 <= reach && km * 1000 < total - 150; km++) mark(pin("pin-km", String(km)), along(line, km * 1000));
        if (k < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };
    if (ready.current) draw();
    else m.once("route-ready", draw);
    return () => {
      cancelAnimationFrame(frame);
      m.off("route-ready", draw);
      marks.forEach((x) => x.remove());
    };
  }, [line, mapStyle]);

  // While walking, the plan goes pale and the part already walked is drawn solid.
  useEffect(() => {
    const m = map.current;
    if (!m) return undefined;
    const paint = () => {
      m.setPaintProperty("route", "line-opacity", now.current.trail ? 0.45 : 1);
      m.getSource("trail").setData(feature(now.current.trail || []));
    };
    if (ready.current) paint();
    else m.once("route-ready", paint);
    return () => m.off("route-ready", paint);
  }, [trail, mapStyle]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    setAway(false);
    if (walking) m.cooperativeGestures.disable(); // the map fills the screen, so one finger moves it
    else {
      m.cooperativeGestures.enable();
      if (ready.current) requestAnimationFrame(() => showAll(0));
    }
  }, [walking, mapStyle]);

  useEffect(() => {
    const m = map.current;
    if (!m || !me) return;
    const at = [me.lon, me.lat];
    if (!dot.current) dot.current = new maplibregl.Marker({ element: pin("me-dot") }).setLngLat(at).addTo(m);
    dot.current.setLngLat(at);
    if (walking && !away && !held.current) m.easeTo({ center: at, zoom: Math.max(m.getZoom(), 16), duration: still() ? 0 : 600 });
  }, [me, walking, away, mapStyle]);

  return (
    <div className="route-map">
      <div ref={box} className="route-canvas" role="region" aria-label="Map of the route" />
      {away && (
        <button
          type="button"
          className="route-centre"
          onClick={() => {
            setAway(false);
            if (!walking) showAll();
          }}
        >
          {walking ? "Back to me" : "Whole route"}
        </button>
      )}
    </div>
  );
}

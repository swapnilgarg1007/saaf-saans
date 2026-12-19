import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import { still as reduced } from "../lib/pixels.js";
import { along, metres } from "../lib/track.js";

const feature = (line) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } });
const length = (line) => line.reduce((s, p, i) => (i ? s + metres(line[i - 1], p) : 0), 0);

/** The Amazon Location map with one route on it, and a blue dot for the person. Loaded only when a route is found. */
export default function RouteMap({ mapStyle, line, me, following }) {
  const box = useRef(null);
  const map = useRef(null);
  const dot = useRef(null);
  const live = useRef(line);
  live.current = line;

  useEffect(() => {
    const m = new maplibregl.Map({
      container: box.current, style: mapStyle, center: live.current[0], zoom: 14, attributionControl: { compact: true }, cooperativeGestures: true, pitchWithRotate: false, dragRotate: false,
    });
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    m.on("load", () => {
      m.addSource("route", { type: "geojson", data: feature([]) });
      const round = { "line-cap": "round", "line-join": "round" };
      m.addLayer({ id: "route-edge", type: "line", source: "route", layout: round, paint: { "line-color": "#fff", "line-width": 10 } });
      m.addLayer({ id: "route", type: "line", source: "route", layout: round, paint: { "line-color": "#f4412f", "line-width": 5.5 } });
      m.fire("route-ready");
    });
    return () => {
      map.current = null;
      dot.current = null;
      m.remove();
    };
  }, [mapStyle]);

  // Draw the route from start to finish, once for each route.
  useEffect(() => {
    const m = map.current;
    if (!m) return undefined;
    let frame = 0;
    const draw = () => {
      const bounds = line.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(line[0], line[0]));
      m.fitBounds(bounds, { padding: 56, duration: 0, maxZoom: 17 });
      const total = length(line);
      const began = performance.now();
      const step = (now) => {
        const k = reduced() ? 1 : Math.min(1, (now - began) / 1400);
        const reach = total * (1 - (1 - k) ** 3);
        let gone = 0;
        const part = [line[0]];
        for (let i = 1; i < line.length && gone < reach; i++) {
          gone += metres(line[i - 1], line[i]);
          part.push(gone <= reach ? line[i] : along(line, reach));
        }
        m.getSource("route")?.setData(feature(k === 1 ? line : part));
        if (k < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };
    if (m.getSource("route")) draw();
    else m.once("route-ready", draw);
    return () => {
      cancelAnimationFrame(frame);
      m.off("route-ready", draw);
    };
  }, [line, mapStyle]);

  useEffect(() => {
    const m = map.current;
    if (!m || !me) return;
    if (!dot.current) {
      const el = document.createElement("div");
      el.className = "me-dot";
      dot.current = new maplibregl.Marker({ element: el }).setLngLat([me.lon, me.lat]).addTo(m);
    }
    dot.current.setLngLat([me.lon, me.lat]);
    if (following) m.easeTo({ center: [me.lon, me.lat], zoom: Math.max(m.getZoom(), 16), duration: 600 });
  }, [me, following, mapStyle]);

  return <div ref={box} className="route-map" role="region" aria-label="Map of the route" />;
}

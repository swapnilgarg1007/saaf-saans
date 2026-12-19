import { useEffect, useMemo, useRef } from "react";
import { mountAirWidget, widgetDay } from "../lib/airWidget.js";

/** One face and one slider for the next 24 hours. `hours` starts at midnight today. */
export default function AirWidget({ hours, from, now, air }) {
  const root = useRef(null);
  const kept = useRef({ adult: false, seen: false }); // survives a forecast refresh
  const day = useMemo(() => hours && widgetDay(hours, from, now), [hours, from]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!day) return undefined;
    const unmount = mountAirWidget(root.current, day, {
      small: !kept.current.seen && window.matchMedia("(max-width: 860px)").matches,
      intro: !kept.current.seen,
      adult: kept.current.adult,
      onAdult: (adult) => (kept.current.adult = adult),
      onMove: (minute, pm) => (air.current = { minute, pm }),
    });
    kept.current.seen = true;
    return unmount;
  }, [day, air]);
  return day ? <section className="air" ref={root} aria-label="Best time to go out" /> : null;
}

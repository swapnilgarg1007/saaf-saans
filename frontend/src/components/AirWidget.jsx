import { useEffect, useMemo, useRef } from "react";
import { mountAirWidget, widgetDay } from "../lib/airWidget.js";

/** One face and one slider for the next 24 hours. `hours` starts at midnight today. */
export default function AirWidget({ hours, from, now }) {
  const root = useRef(null);
  const day = useMemo(() => hours && widgetDay(hours, from, now), [hours, from]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!day) return undefined;
    return mountAirWidget(root.current, day, { small: window.matchMedia("(max-width: 860px)").matches });
  }, [day]);
  return day ? <section className="air" ref={root} aria-label="Best time to go out" /> : null;
}

import { useEffect, useState } from "react";
import { getStation } from "../api.js";

/** The nearest monitoring station's latest reading for a place; undefined while loading, null if none. */
export function useStation(location, off = false) {
  const key = off || !location ? "" : `${location.lat},${location.lon}`;
  const [state, setState] = useState({ key: "", reading: undefined });
  useEffect(() => {
    if (!key) return undefined;
    const control = new AbortController();
    getStation(location, control.signal).then((reading) => !control.signal.aborted && setState({ key, reading }));
    return () => control.abort();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state.reading : undefined;
}

import { isInIndia } from "./cities.js";

const API = "https://geocoding-api.open-meteo.com/v1/search";

/** Places in India matching what the person typed: [{ name, detail, lat, lon }]. */
export async function searchPlaces(query, signal) {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = `${API}?name=${encodeURIComponent(q)}&count=8&language=en&format=json&countryCode=IN`;
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error("Place search isn't working right now. Pick a city instead.");
  const data = await r.json();
  const seen = new Set();
  const towns = (data.results || [])
    .filter((p) => isInIndia(p.latitude, p.longitude))
    .map((p) => {
      const parts = [p.admin2, p.admin1].filter((x) => x && x !== p.name);
      return {
        name: p.name,
        detail: [...new Set(parts)].join(", "),
        // Four decimals is about 10 m: enough to find the nearest monitoring station.
        lat: Number(p.latitude.toFixed(4)),
        lon: Number(p.longitude.toFixed(4)),
      };
    })
    .filter((p) => {
      const k = `${p.name}|${p.detail}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  // Open-Meteo knows towns and cities but not neighbourhoods like Govindpuram or Indirapuram.
  // Only then ask OpenStreetMap, and only once typing has paused, to keep within its usage policy.
  return towns.length || q.length < 3 ? towns : searchLocalities(q, signal);
}

const OSM = "https://nominatim.openstreetmap.org/search";
const osmCache = new Map();
export const OSM_TIMEOUT_MS = 5000;

/** Neighbourhoods, roads and landmarks in India from OpenStreetMap (Nominatim). */
export async function searchLocalities(query, signal, pauseMs = 600) {
  const q = query.trim();
  const key = q.toLowerCase();
  if (osmCache.has(key)) return osmCache.get(key);
  await new Promise((resolve, reject) => {
    const t = setTimeout(resolve, pauseMs);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("Aborted", "AbortError")); });
  });
  const url = `${OSM}?q=${encodeURIComponent(q)}&countrycodes=in&format=jsonv2&addressdetails=1&limit=6&accept-language=en`;
  // OpenStreetMap's free server can be slow or busy: give up after a few seconds rather than
  // leave "Searching…" on screen.
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), OSM_TIMEOUT_MS);
  const stop = () => timeout.abort();
  signal?.addEventListener("abort", stop);
  let found;
  try {
    const r = await fetch(url, { signal: timeout.signal });
    found = r.ok ? await r.json() : [];
  } catch (e) {
    if (signal?.aborted) throw e;
    return [];  // timed out or offline: not cached, so the next try asks again
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
  const seen = new Set();
  const out = (Array.isArray(found) ? found : [])
    // A single house ("D-489 Govindpuram") is too precise: the area, road or landmark is enough.
    .filter((p) => !["building", "house"].includes(p.category) && p.addresstype !== "building")
    .map((p) => {
      const a = p.address || {};
      const area = a.suburb || a.neighbourhood || a.quarter || a.residential || a.village || a.town;
      const town = a.city || a.town || a.county || a.state_district;
      const name = area && area.toLowerCase().includes(key) ? area : p.name || area || town;
      const lat = Number(Number(p.lat).toFixed(4));
      const lon = Number(Number(p.lon).toFixed(4));
      return { name, detail: [...new Set([town, a.state].filter((x) => x && x !== name))].join(", "), lat, lon };
    })
    .filter((p) => p.name && isInIndia(p.lat, p.lon))
    .filter((p) => {
      // Many OSM hits are the same area (a road, a bus stop, a building): keep one per area.
      const k = `${p.name.toLowerCase()}|${p.detail}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  osmCache.set(key, out);
  return out;
}

/** Short label for a picked place, kept under the API's 80-character limit. */
export function placeLabel(p) {
  const town = p.detail ? p.detail.split(", ")[0] : "";
  return (town && town !== p.name ? `${p.name}, ${town}` : p.name).slice(0, 80);
}

/** Straight-line distance in km. */
export function kmBetween(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

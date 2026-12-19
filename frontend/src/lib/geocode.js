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
  return (data.results || [])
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

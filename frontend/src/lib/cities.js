export const CITIES = [
  { name: "Delhi", lat: 28.61, lon: 77.21 },
  { name: "Noida", lat: 28.54, lon: 77.39 },
  { name: "Gurugram", lat: 28.46, lon: 77.03 },
  { name: "Lucknow", lat: 26.85, lon: 80.95 },
  { name: "Kanpur", lat: 26.45, lon: 80.33 },
  { name: "Patna", lat: 25.59, lon: 85.14 },
  { name: "Jaipur", lat: 26.91, lon: 75.79 },
  { name: "Chandigarh", lat: 30.73, lon: 76.78 },
  { name: "Amritsar", lat: 31.63, lon: 74.87 },
  { name: "Ludhiana", lat: 30.9, lon: 75.86 },
];

// The backend reads every forecast in India time, so places outside India would be wrong.
export function isInIndia(lat, lon) {
  return lat >= 6 && lat <= 37.5 && lon >= 68 && lon <= 97.5;
}

import { isInIndia } from "./cities.js";

const ERRORS = {
  1: "Location permission is off. Allow it in your browser, or pick a city.",
  2: "Your device couldn't find its location. Pick a city instead.",
  3: "Finding your location took too long. Pick a city instead.",
};

/** The device's place as { name, lat, lon }. Throws an Error with a message for the family. */
export function findLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error(ERRORS[2]));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        // Two decimals is about 1 km. The forecast grid is 45 km, so nothing finer is needed.
        const lat = Number(coords.latitude.toFixed(2));
        const lon = Number(coords.longitude.toFixed(2));
        if (!isInIndia(lat, lon)) reject(new Error("Saaf Saans only covers India for now. Pick a city."));
        else resolve({ name: "Your location", lat, lon });
      },
      (e) => reject(new Error(ERRORS[e.code] || ERRORS[2])),
      { timeout: 10000, maximumAge: 600000 }
    );
  });
}

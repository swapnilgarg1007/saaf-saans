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
        // Three decimals is about 100 m: close enough to pick the right nearby monitoring station,
        // without sending the exact house.
        const lat = Number(coords.latitude.toFixed(3));
        const lon = Number(coords.longitude.toFixed(3));
        if (!isInIndia(lat, lon)) reject(new Error("Saaf Saans only covers India for now. Pick a city."));
        else resolve({ name: "Your location", lat, lon });
      },
      (e) => reject(new Error(ERRORS[e.code] || ERRORS[2])),
      { timeout: 10000, maximumAge: 600000 }
    );
  });
}

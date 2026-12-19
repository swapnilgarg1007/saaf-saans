import { IS_MOCK } from "../api.js";
import { isInIndia } from "./cities.js";
import { along } from "./track.js";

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

const fixOf = ({ coords }) => ({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy });

/** Exactly where the person is, for a route that starts at their door. Used once and not kept. */
export async function whereAmI() {
  if (IS_MOCK) return (await import("../mock/route.js")).HOME;
  if (!navigator.geolocation) throw new Error("This device can't share its location.");
  const fix = await new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition((got) => resolve(fixOf(got)), (e) => reject(new Error(e.code === 1 ? "Allow location in your browser to find a route near you." : "Couldn't find where you are. Step outside or turn on GPS, then try again.")), {
      enableHighAccuracy: true, timeout: 15000, maximumAge: 30000,
    }),
  );
  if (!isInIndia(fix.lat, fix.lon)) throw new Error("Routes only cover India for now.");
  return fix;
}

/** Follows the person as they move. Returns a function that stops. In mock mode a pretend walker goes round the route. */
export function watchMe(onFix, onError, line) {
  if (IS_MOCK) {
    let gone = 0;
    const id = setInterval(() => {
      const [lon, lat] = along(line, (gone += 7));
      onFix({ lat, lon, accuracy: 6 });
    }, 700);
    return () => clearInterval(id);
  }
  const id = navigator.geolocation.watchPosition((got) => onFix(fixOf(got)), (e) => e.code === 1 && onError("Location was turned off, so the dot has stopped."), { enableHighAccuracy: true, maximumAge: 2000 });
  return () => navigator.geolocation.clearWatch(id);
}

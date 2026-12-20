import { IS_MOCK } from "../api.js";
import { isInIndia } from "./cities.js";
import { along } from "./track.js";

export const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const fixOf = ({ coords }) => ({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy });

/** Exactly where the person is, for a route that starts at their door. Used once and not kept.
 * Without a usable location the route starts from the plan's own place, with the reason in `instead`. */
export async function whereAmI(place) {
  if (IS_MOCK) return (await import("../mock/route.js")).HOME;
  const from = (why) => ({ lat: place.lat, lon: place.lon, instead: `${why} This route starts from ${place.name || "the place in your plan"}.` });
  if (!navigator.geolocation) return from("This device can't share its location.");
  try {
    const fix = await new Promise((resolve, reject) =>
      navigator.geolocation.getCurrentPosition((got) => resolve(fixOf(got)), reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }),
    );
    return isInIndia(fix.lat, fix.lon) ? fix : from("You're outside India.");
  } catch (e) {
    return from(e.code === 1 ? "Location is off in your browser." : "Couldn't find where you are.");
  }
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

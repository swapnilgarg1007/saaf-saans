import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { findRoutes, IS_MOCK } from "../api.js";
import { still, watchMe, whereAmI } from "../lib/myRoute.js";
import { formatTime } from "../lib/time.js";
import { addFix, clock, km, pace } from "../lib/track.js";
import { LENGTHS } from "../lib/walks.js";

const RouteMap = lazy(() => import("./RouteMap.jsx"));
const MODES = [["walk", "Walk"], ["jog", "Jog"]];

function Pick({ label, options, value, onChange, disabled }) {
  return (
    <div className="segmented segmented-light" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <label key={v}>
          <input type="radio" name={label} checked={value === v} disabled={disabled} onChange={() => onChange(v)} />
          <span>{text}</span>
        </label>
      ))}
    </div>
  );
}

/** A loop for the walk or jog in the plan, from where you are. `walk` comes from walkFor(). */
export default function RouteFinder({ walk, place }) {
  const { slow } = walk;
  const when = walk.must ? `Only if ${walk.who} must go out: ${formatTime(walk.start)}, with an N95` : `For ${walk.who} at ${formatTime(walk.start)}${walk.mask ? ", with an N95" : ""}`;
  const [mode, setMode] = useState(walk.must ? "walk" : walk.mode);
  const [minutes, setMinutes] = useState(walk.must ? 15 : walk.minutes);
  const [state, setState] = useState({ busy: "", error: "" });
  const [found, setFound] = useState(null); // { routes, style }
  const [pick, setPick] = useState(0);
  const [me, setMe] = useState(null);
  const [going, setGoing] = useState(null); // { began, track, done? }
  const [, tick] = useState(0);
  const stopWatch = useRef(null);
  const wake = useRef(null);
  const card = useRef(null);

  const quiet = () => {
    stopWatch.current?.();
    stopWatch.current = null;
    wake.current?.release?.().catch(() => {});
    wake.current = null;
  };
  useEffect(() => quiet, []);
  const moving = going && !going.done;
  useEffect(() => {
    if (!moving) return undefined;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [moving]);

  // On a phone the map fills the screen while walking, so the page behind it must hold still.
  useEffect(() => {
    document.documentElement.classList.toggle("walking", Boolean(moving));
    return () => document.documentElement.classList.remove("walking");
  }, [moving]);
  const hasRoute = Boolean(found);
  useEffect(() => {
    if (hasRoute) card.current?.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" });
  }, [hasRoute]);

  const find = async () => {
    quiet();
    setGoing(null);
    setState({ busy: "Finding you…", error: "" });
    try {
      const at = await whereAmI(place);
      setState({ busy: "Looking for parks and quiet streets…", error: "" });
      const got = await findRoutes({ lat: at.lat, lon: at.lon, mode, minutes, slow });
      setMe(at);
      setFound(got);
      setPick(0);
      setState({ busy: "", error: "" });
    } catch (e) {
      setState({ busy: "", error: e.message });
    }
  };

  const start = () => {
    const line = found.routes[pick].line;
    setGoing({ began: Date.now(), track: { last: null, distance: 0 } });
    navigator.wakeLock?.request?.("screen").then((l) => (wake.current = l), () => {}); // keep the map lit while walking
    stopWatch.current = watchMe(
      (fix) => {
        setMe(fix);
        setGoing((g) => (g && !g.done ? { ...g, track: addFix(g.track, fix) } : g));
      },
      (message) => setState({ busy: "", error: message }),
      line,
    );
  };
  const finish = () => {
    quiet();
    setGoing((g) => ({ ...g, done: (Date.now() - g.began) / 1000 }));
  };

  // Never hand someone a route on a day the plan says to stay in.
  if (walk.indoors && !walk.must) {
    return (
      <section className="route" aria-labelledby="route-title">
        <h3 id="route-title">Walking and jogging map</h3>
        <p>No route this time: the air is above the limit for {walk.who}, so the plan is to stay indoors.</p>
      </section>
    );
  }

  const route = found?.routes[pick];
  const seconds = going ? (going.done ?? (Date.now() - going.began) / 1000) : 0;
  const stats = !route
    ? []
    : going
      ? [[km(going.track.distance), "km"], [clock(seconds), "time"], [pace(going.track.distance, seconds), "min per km"]]
      : [[km(route.distance_m), "km"], [route.minutes, "min"], ...(route.main_road_pct === null ? [] : [[`${route.main_road_pct}%`, "on main roads"]])];

  return (
    <section className="route" aria-labelledby="route-title">
      <div className="route-ask">
        <h3 id="route-title">Walking and jogging map</h3>
        {walk.must ? (
          <p>
            The plan is to stay indoors. <b>{when}.</b> Here's a short, slow loop near you. Don't jog: hard breathing takes in more smog.
          </p>
        ) : (
          <p>{when}: a loop from where you are, through a park if there's one close by, keeping off main roads where it can.</p>
        )}
        <div className="route-picks">
          {!walk.must && <Pick label="Walk or jog" options={MODES} value={mode} onChange={setMode} disabled={Boolean(state.busy || moving)} />}
          <Pick label="How long" options={(walk.must ? [15, 30] : LENGTHS).map((m) => [m, `${m} min`])} value={minutes} onChange={setMinutes} disabled={Boolean(state.busy || moving)} />
          <button type="button" className="button-main" onClick={find} disabled={Boolean(state.busy || moving)}>
            {state.busy || (found ? "Find again" : "Find a route")}
          </button>
        </div>
        <p className="note">{IS_MOCK ? "This preview draws a made-up neighbourhood, and the dot moves faster than you would. The real one starts where you are, on Amazon's map." : "Uses your location to draw the route and the blue dot. We don't store it."}</p>
        {me?.instead && <p className="note" role="status">{me.instead}</p>}
        {state.error && <p className="error" role="alert">{state.error}</p>}
      </div>
      {route && (
        <div className={`route-found${moving ? " route-moving" : ""}`} ref={card}>
          <Suspense fallback={<div className="route-map route-wait" role="status">Loading the map…</div>}>
            <RouteMap mapStyle={found.style} line={route.line} me={me?.instead ? null : me} trail={going?.track.trail} walking={Boolean(moving)} />
          </Suspense>
          <div className="route-bar">
            <div>
              <h3>{going?.done ? "Done. Well done!" : route.name}</h3>
              {!going && when && <p>{when}</p>}
            </div>
            <dl className="route-stats">
              {stats.map(([value, label]) => (
                <div key={label}>
                  <dd>{value}</dd>
                  <dt>{label}</dt>
                </div>
              ))}
            </dl>
            <div className="route-go">
              {moving ? (
                <button type="button" className="button-main button-stop" onClick={finish}>Finish</button>
              ) : me?.instead ? null : (
                <button type="button" className="button-main" onClick={start}>{going ? "Start again" : "Start"}</button>
              )}
              {!moving && found.routes.length > 1 && (
                <button
                  type="button"
                  className="button-quiet"
                  onClick={() => {
                    setGoing(null);
                    setPick((pick + 1) % found.routes.length);
                  }}
                >
                  Another route
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

import { useEffect, useRef, useState } from "react";
import { getShared, planDay, warmUp } from "./api.js";
import DescribeDay from "./components/DescribeDay.jsx";
import HowItWorks from "./components/HowItWorks.jsx";
import OpeningScreen from "./components/OpeningScreen.jsx";
import FamilyStep from "./components/FamilyStep.jsx";
import Footer from "./components/Footer.jsx";
import Header from "./components/Header.jsx";
import LocationStep from "./components/LocationStep.jsx";
import PlansStep, { newPlan } from "./components/PlansStep.jsx";
import Results from "./components/Results.jsx";
import { CITIES } from "./lib/cities.js";
import { buildRequest, fromParsed, REPLAY, validate } from "./lib/request.js";
import { formatDate, istDate } from "./lib/time.js";

// For recording the demo: open the site with ?demo to use one saved Delhi day, so every take has the same numbers.
const DEMO = new URLSearchParams(window.location.search).has("demo");

/** The current address with ?plan=<id> set or removed, keeping ?demo. */
function addressWithPlan(id) {
  const params = new URLSearchParams(window.location.search);
  if (id) params.set("plan", id);
  else params.delete("plan");
  const query = params.toString().replace(/=(?=&|$)/g, "");
  return `${window.location.pathname}${query ? `?${query}` : ""}`;
}

// Plans made in this tab, so a refresh can bring back the form too. Session storage only.
function saveOwn(id, form, describe) {
  try {
    sessionStorage.setItem(`saaf-saans-own-${id}`, JSON.stringify({ form, describe }));
  } catch {
    /* storage can be off; the plan still opens from the link */
  }
}
function readOwn(id) {
  try {
    return JSON.parse(sessionStorage.getItem(`saaf-saans-own-${id}`) || "null");
  } catch {
    return null;
  }
}

// The plan on screen but not shared, so a refresh keeps it. This tab only; gone when the tab closes.
const CURRENT = "saaf-saans-current";
function saveCurrent(value) {
  try {
    sessionStorage.setItem(CURRENT, JSON.stringify(value));
  } catch {
    /* storage can be off; the plan just won't survive a refresh */
  }
}
function readCurrent() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(CURRENT) || "null");
    return saved?.shown?.result && saved.form && Boolean(saved.form.replay) === DEMO ? saved : null;
  } catch {
    return null;
  }
}
/** What to open with: the browser keeps history.state across a refresh, so we know which page it was. */
function restored() {
  const page = window.history.state?.page;
  if (page !== "results" && page !== "form") return null;
  if (new URLSearchParams(window.location.search).get("plan")) return null;
  const saved = readCurrent();
  if (!saved) return null;
  // A form left open overnight must not ask for yesterday.
  if (!saved.form.replay && saved.form.date < istDate(0)) saved.form.date = istDate(1);
  return { form: saved.form, describe: saved.describe || "", planned: page === "results" ? saved.shown : null };
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function emptyForm() {
  const people = [{ id: "p1", name: "", type: "healthy_adult" }];
  return { replay: DEMO, location: CITIES[0], date: istDate(1), people, plans: [newPlan([], people)] };
}

export default function App() {
  const [start] = useState(restored);
  const [form, setForm] = useState(() => start?.form || emptyForm());
  const [filled, setFilled] = useState(0); // goes up when the whole form is replaced, so finished plans show folded
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState(null);
  const [planned, setPlanned] = useState(start?.planned || null); // { request, result, shared?, expiresAt? }
  const [opening, setOpening] = useState(() => new URLSearchParams(window.location.search).get("plan"));
  const [sharedError, setSharedError] = useState("");
  const [describe, setDescribe] = useState(start?.describe || "");
  const formRef = useRef(null);
  const shownPlans = useRef(new Map()); // plans seen on this page, by id, so Back and Forward are instant
  const wanted = useRef(null); // the plan id being loaded; a newer Back or Forward replaces it

  /** Show one plan again, with the form that made it if it was made in this tab. */
  const show = (id, shown) => {
    const own = readOwn(id);
    if (own) {
      setForm(own.form);
      setDescribe(own.describe || "");
      setErrors({});
      setFilled((n) => n + 1);
    }
    shownPlans.current.set(id, shown);
    setPlanned(shown);
  };

  const loadPlan = (id) => {
    wanted.current = id;
    setOpening(id);
    getShared(id)
      .then((d) => {
        if (wanted.current !== id) return;
        // A plan made in this tab (then refreshed) opens as your own, not as "shared with you".
        show(id, { request: d.request, result: d.result, shared: !readOwn(id), expiresAt: d.expires_at, offline: Boolean(d.offline) });
      })
      .catch((e) => {
        if (wanted.current !== id) return;
        setSharedError(e.message);
        setPlanned(null);
        // Drop the broken link from the address bar so a reload doesn't show the error again.
        window.history.replaceState(null, "", addressWithPlan(null));
      })
      .finally(() => {
        if (wanted.current !== id) return;
        wanted.current = null;
        setOpening(null);
      });
  };

  useEffect(() => {
    warmUp();
    if (opening) loadPlan(opening);
    // Back from the results goes to the form; Back or Forward to a plan's address shows that plan.
    const onPop = () => {
      const id = new URLSearchParams(window.location.search).get("plan");
      wanted.current = null;
      setOpening(null);
      setSharedError("");
      const saved = !id && window.history.state?.page === "results" ? readCurrent() : null;
      if (!id) setPlanned(saved?.shown || null);
      else if (shownPlans.current.has(id)) show(id, shownPlans.current.get(id));
      else loadPlan(id);
    };
    window.addEventListener("popstate", onPop);
    return () => {
      wanted.current = null;
      window.removeEventListener("popstate", onPop);
    };
    // Only on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const leaveShared = () => {
    window.history.pushState(null, "", addressWithPlan(null));
    setPlanned(null);
    setSharedError("");
  };

  /** Back to the filled-in form, not the top of the opening screen. */
  const editPlans = () => {
    window.history.pushState({ page: "form" }, "", addressWithPlan(null));
    setPlanned(null);
    requestAnimationFrame(() => document.getElementById("manual")?.scrollIntoView({ block: "start" }));
  };

  /** The logo: to the opening screen from anywhere. What's been filled in stays. */
  const goHome = () => {
    wanted.current = null;
    setOpening(null);
    setSharedError("");
    if (planned || opening) {
      window.history.pushState(planned?.shared || opening ? null : { page: "form" }, "", addressWithPlan(null));
      setPlanned(null);
    }
    const smooth = !planned && !opening && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" }));
  };

  const update = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors({});
  };

  const fillFromText = (parsed) => {
    setFilled((n) => n + 1);
    update(fromParsed(parsed));
    setFailure(null);
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => {
      // On a phone, keep "Plan my day" in view; on a bigger screen, show the filled-in form.
      const phone = window.matchMedia("(max-width: 860px)").matches;
      const target = document.querySelector(phone ? ".filled-row" : "#manual");
      target?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: phone ? "center" : "start" });
    });
  };

  const submit = async (extra = {}) => {
    const found = validate(form);
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length) {
      requestAnimationFrame(() => {
        const first = formRef.current?.querySelector(".error");
        first?.scrollIntoView({ block: "center" });
        // Put the keyboard on the first field that needs fixing.
        const field = first?.closest("li, section, fieldset")?.querySelector("input:not([type=hidden]), select, textarea");
        field?.focus({ preventScroll: true });
      });
      return;
    }
    const request = { ...buildRequest(form), ...extra };
    setLoading(true);
    try {
      const result = await planDay(request);
      const shown = { request, result };
      setPlanned(shown);
      // A history entry, so Back returns to the form. Nothing is saved on the server until the person shares.
      saveCurrent({ shown, form, describe });
      window.history.replaceState({ page: "form" }, ""); // so a refresh after Back keeps the form too
      window.history.pushState({ page: "results" }, "", addressWithPlan(null));
    } catch (e) {
      setFailure(e);
      setTimeout(() => formRef.current?.querySelector(".failure")?.scrollIntoView({ block: "center" }), 50);
    } finally {
      setLoading(false);
    }
  };

  const landing = !opening && !planned;
  const hasDetails = filled > 0 || form.people.some((p) => p.name.trim());
  const header = <Header disabled={loading} tagline={!landing} home={addressWithPlan(null)} onHome={goHome} />;

  return (
    <>
      {landing && (
        <OpeningScreen
          header={header}
          location={form.replay ? REPLAY.location : form.location}
          replay={form.replay}
          onPick={(location) => update({ location })}
        >
          {sharedError && (
            <p className="notice opening-notice" role="alert">
              {sharedError} You can plan your own day here.
            </p>
          )}
          <DescribeDay onFill={fillFromText} onPlan={() => submit()} disabled={loading} text={describe} onText={setDescribe} />
        </OpeningScreen>
      )}
      <div className="page">
        {!landing && header}
        {opening ? (
          <main className="opening" aria-busy="true">
            <p role="status">
              <span className="haze-loader" aria-hidden="true"><i /><i /><i /><i /><i /></span>
              Opening the plan your family shared…
            </p>
          </main>
        ) : planned ? (
          <Results
            key={planned.result.share_id}
            request={planned.request}
            result={planned.result}
            shared={Boolean(planned.shared)}
            expiresAt={planned.expiresAt}
            offline={Boolean(planned.offline)}
            onEdit={planned.shared ? leaveShared : editPlans}
            onShared={(id) => {
              // Shared: ?plan=<id> in the address, so a refresh keeps the plan.
              const shown = { ...planned, result: { ...planned.result, share_id: id } };
              shownPlans.current.set(id, shown);
              saveOwn(id, form, describe);
              window.history.replaceState(null, "", addressWithPlan(id));
            }}
          />
        ) : (
          <main>
            <div className="manual" id="manual">
              <h2>{hasDetails ? "Check the details" : "Or fill it in yourself"}</h2>
              <p className="note">{hasDetails ? "Fix anything that's not right, then plan your day." : "The box at the top can fill this in for you."}</p>
            </div>
            <form
              ref={formRef}
              noValidate
              aria-busy={loading}
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <fieldset className="steps" disabled={loading}>
                <LocationStep form={form} update={update} />
                <FamilyStep form={form} update={update} errors={errors} />
                <PlansStep key={filled} form={form} update={update} errors={errors} />
              </fieldset>
              <div className="submit">
                {failure && (
                  <div className="failure" role="alert">
                    <p>{failure.message}</p>
                    {failure.retryWithoutAgent && (
                      <button type="button" className="button-quiet" onClick={() => submit({ no_agent: true })}>
                        Plan with fixed rules only
                      </button>
                    )}
                  </div>
                )}
                <div className="submit-row">
                  <p>
                    <b>
                      {count(form.people.length, "person", "people")}, {count(form.plans.length, "plan", "plans")}
                    </b>
                    {form.replay ? REPLAY.location.name : form.location.name}, {formatDate(form.replay ? REPLAY.date : form.date)}
                  </p>
                  <button type="submit" className="button-main button-plan" disabled={loading}>
                    Plan my day
                  </button>
                </div>
                <p className="loading" role="status">
                  {loading && <span className="haze-loader" aria-hidden="true"><i /><i /><i /><i /><i /></span>}
                  {loading && (form.replay ? "Reading the saved smog forecast…" : form.date === istDate(1) ? "Reading tomorrow's smog forecast…" : "Reading the smog forecast…")}
                </p>
              </div>
            </form>
            <HowItWorks />
          </main>
        )}
        <Footer result={planned?.result} />
      </div>
    </>
  );
}

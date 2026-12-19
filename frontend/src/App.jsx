import { useEffect, useRef, useState } from "react";
import { IS_MOCK, familyEmail, getShared, planDay, warmUp } from "./api.js";
import DescribeDay from "./components/DescribeDay.jsx";
import HowItWorks from "./components/HowItWorks.jsx";
import OpeningScreen from "./components/OpeningScreen.jsx";
import FamilyStep from "./components/FamilyStep.jsx";
import Footer from "./components/Footer.jsx";
import Header from "./components/Header.jsx";
import LocationStep from "./components/LocationStep.jsx";
import RouteFinder from "./components/RouteFinder.jsx";
import PlansStep, { newPlan } from "./components/PlansStep.jsx";
import Results from "./components/Results.jsx";
import { CITIES } from "./lib/cities.js";
import { forgetFamily, listNames, loadFamily, saveFamily } from "./lib/family.js";
import { buildRequest, fromParsed, REPLAY, validate } from "./lib/request.js";
import { formatDate, istDate } from "./lib/time.js";
import sample from "./mock/sample-request.json";

// For recording the demo: open the site with ?demo to use one saved Delhi day, so every take has the same numbers.
const DEMO = new URLSearchParams(window.location.search).has("demo") || import.meta.env.VITE_DEMO === "true";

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

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function emptyForm() {
  const people = [{ id: "p1", name: "", type: "healthy_adult" }];
  return { replay: DEMO, location: CITIES[0], date: istDate(1), people, plans: [newPlan([], people)] };
}

export default function App() {
  const [form, setForm] = useState(emptyForm);
  const current = form;
  const [filled, setFilled] = useState(0); // goes up when the whole form is replaced, so finished plans show folded
  const [manual, setManual] = useState(false); // the form stays folded until the family needs it
  const [family, setFamily] = useState(loadFamily); // who was planned for last time, on this device
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState(null);
  const [planned, setPlanned] = useState(null); // { request, result, shared?, expiresAt? }
  const [opening, setOpening] = useState(() => new URLSearchParams(window.location.search).get("plan"));
  const [sharedError, setSharedError] = useState("");
  const [describe, setDescribe] = useState("");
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
        show(id, { request: d.request, result: d.result, shared: !readOwn(id), expiresAt: d.expires_at });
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
      if (!id) setPlanned(null);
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
    window.history.pushState(null, "", addressWithPlan(null));
    setPlanned(null);
    setManual(true);
    requestAnimationFrame(() => document.getElementById("manual")?.scrollIntoView({ block: "start" }));
  };

  const update = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors({});
  };

  const loadExample = () => {
    setFilled((n) => n + 1);
    update({
      location: sample.location,
      date: istDate(1),
      people: structuredClone(sample.people),
      plans: sample.plans.map((p) => ({ note: "", ...structuredClone(p) })),
    });
    setFailure(null);
  };

  const openForm = () => {
    setManual(true);
    requestAnimationFrame(() => document.getElementById("manual")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const fillFromText = (parsed) => {
    setManual(true);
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

  const submit = async (extra = {}, form = current) => {
    const found = validate(form);
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length) {
      setManual(true);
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
      saveFamily({ people: form.people, plans: form.plans, location: form.location });
      setFamily(loadFamily());
      const shown = { request, result };
      setPlanned(shown);
      if (result.share_id && !IS_MOCK) {
        // ?plan=<id> in the address: Back returns to the form and a refresh keeps the plan.
        shownPlans.current.set(result.share_id, shown);
        saveOwn(result.share_id, form, describe);
        window.history.pushState(null, "", addressWithPlan(result.share_id));
      }
    } catch (e) {
      setFailure(e);
      setTimeout(() => formRef.current?.querySelector(".failure")?.scrollIntoView({ block: "center" }), 50);
    } finally {
      setLoading(false);
    }
  };

  /** Last time's family, planned for tomorrow in one tap. */
  const planAgain = () => {
    const next = { ...form, people: family.people, plans: family.plans, location: family.location || form.location, date: istDate(1) };
    setForm(next);
    setFilled((n) => n + 1);
    submit({}, next);
  };

  const landing = !opening && !planned;
  const header = <Header disabled={loading} tagline={!landing} />;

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
          {family && (
            <div className="welcome">
              <p>
                Welcome back, <b>{listNames(family.people.map((p) => (p.name.toLowerCase() === "me" ? "you" : p.name)))}</b>.
              </p>
              <button type="button" className="button-main" onClick={planAgain} disabled={loading}>
                {loading ? "Reading the forecast…" : form.replay ? "Plan the day" : "Plan tomorrow"}
              </button>
              <button
                type="button"
                className="button-link"
                onClick={() => {
                  const mail = loadFamily()?.mail;
                  if (mail) familyEmail("/stop", { family_id: mail.family_id }).catch(() => {}); // the emails stop too
                  forgetFamily();
                  setFamily(null);
                }}
              >
                Forget us
              </button>
              <p className="note">Saved on this device only.</p>
            </div>
          )}
          <DescribeDay onFill={fillFromText} onPlan={() => submit()} disabled={loading} text={describe} onText={setDescribe} onManual={manual ? undefined : openForm} />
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
            onEdit={planned.shared ? leaveShared : editPlans}
          />
        ) : (
          <main>
            {manual && (
            <>
            <div className="manual" id="manual">
              <h2>Check the details</h2>
              <button type="button" className="button-quiet" onClick={loadExample} disabled={loading}>
                Load Meera's example
              </button>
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
            </>
            )}
            <RouteFinder slow={(family?.people || []).some((p) => p.type !== "healthy_adult")} />
            <HowItWorks />
          </main>
        )}
        <Footer result={planned?.result} />
      </div>
    </>
  );
}

import { useRef, useState } from "react";
import { planDay } from "./api.js";
import FamilyStep from "./components/FamilyStep.jsx";
import Footer from "./components/Footer.jsx";
import Header from "./components/Header.jsx";
import LocationStep from "./components/LocationStep.jsx";
import PlansStep, { newPlan } from "./components/PlansStep.jsx";
import Results from "./components/Results.jsx";
import { CITIES } from "./lib/cities.js";
import { buildRequest, validate } from "./lib/request.js";
import { istDate } from "./lib/time.js";
import sample from "./mock/sample-request.json";

function emptyForm() {
  const people = [{ id: "p1", name: "", type: "healthy_adult" }];
  return { replay: false, location: CITIES[0], date: istDate(1), people, plans: [newPlan([], people)] };
}

export default function App() {
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState(null);
  const [planned, setPlanned] = useState(null); // { request, result }
  const formRef = useRef(null);

  const update = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors({});
  };

  const loadExample = () => {
    update({
      location: sample.location,
      date: istDate(1),
      people: structuredClone(sample.people),
      plans: sample.plans.map((p) => ({ note: "", ...structuredClone(p) })),
    });
    setFailure(null);
  };

  const submit = async (extra = {}) => {
    const found = validate(form);
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length) {
      requestAnimationFrame(() => formRef.current?.querySelector(".error")?.scrollIntoView({ block: "center" }));
      return;
    }
    const request = { ...buildRequest(form), ...extra };
    setLoading(true);
    try {
      setPlanned({ request, result: await planDay(request) });
    } catch (e) {
      setFailure(e);
    } finally {
      setLoading(false);
    }
  };

  const changeReplay = (replay) => {
    update({ replay });
    setPlanned(null);
  };

  return (
    <div className="page">
      <Header replay={form.replay} onReplay={changeReplay} disabled={loading} />
      {planned ? (
        <Results request={planned.request} result={planned.result} onEdit={() => setPlanned(null)} />
      ) : (
        <main>
          <div className="intro">
            <p>
              On winter mornings the smog sits low, right when people walk, play and commute. Add your family's outdoor plans and
              see which ones to move.
            </p>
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
              <PlansStep form={form} update={update} errors={errors} />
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
              <button type="submit" className="button-main button-plan" disabled={loading}>
                Plan my day
              </button>
              <p className="loading" role="status">
                {loading && (form.replay ? "Reading the saved smog forecast…" : form.date === istDate(1) ? "Reading tomorrow's smog forecast…" : "Reading the smog forecast…")}
              </p>
            </div>
          </form>
        </main>
      )}
      <Footer result={planned?.result} />
    </div>
  );
}

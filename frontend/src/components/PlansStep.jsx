import { useRef, useState } from "react";
import { durationOptions, formatDuration, timeOptions } from "../lib/options.js";
import { MAX_ITEMS, nextId } from "../lib/request.js";
import { formatTime } from "../lib/time.js";
import Dropdown from "./Dropdown.jsx";
import { CheckIcon, ChevronIcon, KindIcon, PlusIcon } from "./icons.jsx";

const KINDS = [
  ["sport", "Sport"],
  ["exercise", "Exercise"],
  ["commute", "Commute"],
  ["other", "Other"],
].map(([value, label]) => ({ value, label, icon: <KindIcon kind={value} /> }));

export const newPlan = (plans, people) => ({
  id: nextId("a", plans),
  activity: "",
  kind: "exercise",
  usual_start: "07:00",
  duration_min: 45,
  people: people.length === 1 ? [people[0].id] : [],
  window: { earliest: "06:00", latest: "20:00" },
  note: "",
});

function Field({ id, label, className = "", children }) {
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

function PlanFields({ plan, people, error, change, remove, close, fresh }) {
  const id = (name) => `${name}-${plan.id}`;
  const toggle = (pid) =>
    change({ people: plan.people.includes(pid) ? plan.people.filter((x) => x !== pid) : [...plan.people, pid] });
  const time = (name, value, set) => <Dropdown id={id(name)} value={value} options={timeOptions(value)} onChange={set} />;

  return (
    <div className="plan-fields" id={id("fields")}>
      <Field id={id("activity")} label="Activity" className="span-4">
        <input id={id("activity")} value={plan.activity} maxLength={60} autoFocus={fresh} autoComplete="off" placeholder="Morning walk" onChange={(e) => change({ activity: e.target.value })} />
      </Field>
      <Field id={id("kind")} label="Kind" className="span-2">
        <Dropdown id={id("kind")} value={plan.kind} options={KINDS} onChange={(kind) => change({ kind })} />
      </Field>
      <Field id={id("usual")} label="Usually starts">
        {time("usual", plan.usual_start, (usual_start) => change({ usual_start }))}
      </Field>
      <Field id={id("duration")} label="Lasts">
        <Dropdown id={id("duration")} value={Number(plan.duration_min)} options={durationOptions(plan.duration_min)} onChange={(duration_min) => change({ duration_min })} />
      </Field>
      <Field id={id("earliest")} label="Can start from">
        {time("earliest", plan.window.earliest, (earliest) => change({ window: { ...plan.window, earliest } }))}
      </Field>
      <Field id={id("latest")} label="Must end by">
        {time("latest", plan.window.latest, (latest) => change({ window: { ...plan.window, latest } }))}
      </Field>
      <div className="field wide" role="group" aria-labelledby={id("who")}>
        <span className="label" id={id("who")}>
          Who's going
        </span>
        <div className="chips">
          {people.map((p, i) => (
            <button type="button" key={p.id} className="chip" aria-pressed={plan.people.includes(p.id)} onClick={() => toggle(p.id)}>
              {plan.people.includes(p.id) && <CheckIcon />}
              {p.name || `Person ${i + 1}`}
            </button>
          ))}
          {!people.length && <p className="note">Add someone to the family first.</p>}
        </div>
      </div>
      <Field id={id("note")} label="Anything to work around? (optional)" className="wide">
        <input id={id("note")} value={plan.note} maxLength={160} autoComplete="off" placeholder="School from 8 AM to 2 PM" onChange={(e) => change({ note: e.target.value })} />
      </Field>
      {error && (
        <p className="error wide" role="alert">
          {error}
        </p>
      )}
      <div className="plan-actions wide">
        <button type="button" className="button-remove" onClick={remove} aria-label={`Remove ${plan.activity || "this plan"}`}>
          Remove plan
        </button>
        <button type="button" className="button-quiet" onClick={close}>
          Done
        </button>
      </div>
    </div>
  );
}

export default function PlansStep({ form, update, errors }) {
  const { plans, people } = form;
  // A finished plan is one line; an empty one starts open.
  const [open, setOpen] = useState(() => new Set(plans.filter((p) => !p.activity).map((p) => p.id)));
  const fresh = useRef(null);
  const toggle = (id, on) =>
    setOpen((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const add = () => {
    const plan = newPlan(plans, people);
    fresh.current = plan.id;
    toggle(plan.id, true);
    update({ plans: [...plans, plan] });
  };
  const names = (plan) => people.flatMap((p, i) => (plan.people.includes(p.id) ? [p.name || `Person ${i + 1}`] : [])).join(", ");

  return (
    <section className="step step-plans" aria-labelledby="step-plans">
      <h2 id="step-plans">Outdoor plans</h2>
      <ul className="plan-forms">
        {plans.map((plan, i) => {
          const isOpen = open.has(plan.id) || Boolean(errors[plan.id]);
          return (
            <li key={plan.id} className="plan-form">
              <button
                type="button"
                id={`plan-${plan.id}`}
                className="plan-summary"
                aria-expanded={isOpen}
                aria-controls={isOpen ? `fields-${plan.id}` : undefined}
                onClick={() => toggle(plan.id, !isOpen)}
              >
                <span className="plan-icon">
                  <KindIcon kind={plan.kind} />
                </span>
                <span className="plan-text">
                  <b>{plan.activity || `Plan ${i + 1}`}</b>
                  <span>
                    {[names(plan), formatTime(plan.usual_start), formatDuration(plan.duration_min)].filter(Boolean).join(", ")}
                  </span>
                </span>
                <span className="plan-edit">{isOpen ? "Close" : "Edit"}</span>
                <ChevronIcon />
              </button>
              {isOpen && (
                <PlanFields
                  plan={plan}
                  people={people}
                  error={errors[plan.id]}
                  fresh={fresh.current === plan.id}
                  change={(patch) => {
                    toggle(plan.id, true); // a plan opened by an error stays open while it's being fixed
                    update({ plans: plans.map((p) => (p.id === plan.id ? { ...p, ...patch } : p)) });
                  }}
                  remove={() => update({ plans: plans.filter((p) => p.id !== plan.id) })}
                  close={() => {
                    toggle(plan.id, false);
                    document.getElementById(`plan-${plan.id}`)?.focus();
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
      {errors.plans && (
        <p className="error" role="alert">
          {errors.plans}
        </p>
      )}
      <button type="button" className="button-add" onClick={add} disabled={plans.length >= MAX_ITEMS}>
        <PlusIcon /> Add a plan
      </button>
    </section>
  );
}

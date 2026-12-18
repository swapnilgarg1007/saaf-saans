import { MAX_ITEMS, nextId } from "../lib/request.js";

const KINDS = [
  ["sport", "Sport"],
  ["exercise", "Exercise"],
  ["commute", "Commute"],
  ["other", "Other"],
];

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

function PlanForm({ plan, people, error, change, remove, number }) {
  const id = (name) => `${name}-${plan.id}`;
  const toggle = (pid) =>
    change({ people: plan.people.includes(pid) ? plan.people.filter((x) => x !== pid) : [...plan.people, pid] });

  return (
    <li>
      <fieldset className="plan-form">
        <legend>{plan.activity || `Plan ${number}`}</legend>
        <Field id={id("activity")} label="Activity" className="wide">
          <input id={id("activity")} value={plan.activity} maxLength={60} placeholder="Morning walk" onChange={(e) => change({ activity: e.target.value })} />
        </Field>
        <Field id={id("kind")} label="Kind">
          <select id={id("kind")} value={plan.kind} onChange={(e) => change({ kind: e.target.value })}>
            {KINDS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field id={id("duration")} label="Minutes">
          <input id={id("duration")} type="number" inputMode="numeric" min="5" max="720" step="5" value={plan.duration_min} onChange={(e) => change({ duration_min: e.target.value })} />
        </Field>
        <Field id={id("usual")} label="Usual start">
          <input id={id("usual")} type="time" value={plan.usual_start} onChange={(e) => change({ usual_start: e.target.value })} />
        </Field>
        <Field id={id("earliest")} label="Can start from">
          <input id={id("earliest")} type="time" value={plan.window.earliest} onChange={(e) => change({ window: { ...plan.window, earliest: e.target.value } })} />
        </Field>
        <Field id={id("latest")} label="Must end by">
          <input id={id("latest")} type="time" value={plan.window.latest} onChange={(e) => change({ window: { ...plan.window, latest: e.target.value } })} />
        </Field>
        <div className="field wide" role="group" aria-labelledby={id("who")}>
          <span className="label" id={id("who")}>
            Who's going
          </span>
          <div className="chips">
            {people.map((p, i) => (
              <button type="button" key={p.id} className="chip" aria-pressed={plan.people.includes(p.id)} onClick={() => toggle(p.id)}>
                {p.name || `Person ${i + 1}`}
              </button>
            ))}
            {!people.length && <p className="note">Add someone to the family first.</p>}
          </div>
        </div>
        <Field id={id("note")} label="Anything to work around? (optional)" className="wide">
          <input id={id("note")} value={plan.note} maxLength={160} placeholder="School from 8 AM to 2 PM" onChange={(e) => change({ note: e.target.value })} />
        </Field>
        {error && (
          <p className="error wide" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="button-remove" onClick={remove} aria-label={`Remove ${plan.activity || `plan ${number}`}`}>
          Remove plan
        </button>
      </fieldset>
    </li>
  );
}

export default function PlansStep({ form, update, errors }) {
  const { plans, people } = form;
  return (
    <section className="step step-plans" aria-labelledby="step-plans">
      <h2 id="step-plans">Outdoor plans</h2>
      <ul className="plan-forms">
        {plans.map((plan, i) => (
          <PlanForm
            key={plan.id}
            number={i + 1}
            plan={plan}
            people={people}
            error={errors[plan.id]}
            change={(patch) => update({ plans: plans.map((p) => (p.id === plan.id ? { ...p, ...patch } : p)) })}
            remove={() => update({ plans: plans.filter((p) => p.id !== plan.id) })}
          />
        ))}
      </ul>
      {errors.plans && (
        <p className="error" role="alert">
          {errors.plans}
        </p>
      )}
      <button type="button" className="button-quiet" onClick={() => update({ plans: [...plans, newPlan(plans, people)] })} disabled={plans.length >= MAX_ITEMS}>
        Add a plan
      </button>
    </section>
  );
}

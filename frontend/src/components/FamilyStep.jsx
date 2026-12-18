import { IS_MOCK } from "../api.js";
import { MAX_ITEMS, nextId } from "../lib/request.js";
import { PersonIcon } from "./icons.jsx";

export const TYPES = [
  ["healthy_adult", "Healthy adult"],
  ["child", "Child"],
  ["elder", "Elder"],
  ["asthma_heart", "Asthma or heart condition"],
];

export default function FamilyStep({ form, update, errors }) {
  const { people, plans } = form;
  const change = (id, patch) => update({ people: people.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const add = () => update({ people: [...people, { id: nextId("p", people), name: "", type: "healthy_adult" }] });
  const remove = (id) =>
    update({
      people: people.filter((p) => p.id !== id),
      plans: plans.map((a) => ({ ...a, people: a.people.filter((x) => x !== id) })),
    });

  return (
    <section className="step" aria-labelledby="step-family">
      <h2 id="step-family">Family</h2>
      <ul className="people">
        {people.map((p, i) => (
          <li key={p.id} className="person">
            <div className="field">
              <label htmlFor={`name-${p.id}`}>Name</label>
              <div className="row">
                <input
                  id={`name-${p.id}`}
                  value={p.name}
                  maxLength={30}
                  autoComplete="off"
                  aria-invalid={Boolean(errors[p.id])}
                  aria-describedby={errors[p.id] ? `err-${p.id}` : undefined}
                  onChange={(e) => change(p.id, { name: e.target.value })}
                />
                <button type="button" className="button-remove" onClick={() => remove(p.id)} aria-label={`Remove ${p.name || `person ${i + 1}`}`}>
                  Remove
                </button>
              </div>
            </div>
            {errors[p.id] && (
              <p className="error" id={`err-${p.id}`}>
                {errors[p.id]}
              </p>
            )}
            <div className="chips" role="group" aria-label={`${p.name || `Person ${i + 1}`} is a`}>
              {TYPES.map(([type, label]) => (
                <button type="button" key={type} className="chip" aria-pressed={p.type === type} onClick={() => change(p.id, { type })}>
                  <PersonIcon type={type} size={18} />
                  {label}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {errors.people && (
        <p className="error" role="alert">
          {errors.people}
        </p>
      )}
      <button type="button" className="button-quiet" onClick={add} disabled={people.length >= MAX_ITEMS}>
        Add a person
      </button>
      {!IS_MOCK && <p className="note">Names, health tags and plans are saved with your result. Nicknames work fine.</p>}
    </section>
  );
}

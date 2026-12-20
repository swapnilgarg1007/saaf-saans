import { useRef } from "react";
import { IS_MOCK } from "../api.js";
import { LIMITS } from "../lib/limits.js";
import { MAX_ITEMS, nextId } from "../lib/request.js";
import Dropdown from "./Dropdown.jsx";
import { CloseIcon, PersonIcon, PlusIcon } from "./icons.jsx";

const TYPES = [
  ["healthy_adult", "Healthy adult"],
  ["child", "Child"],
  ["elder", "Elder"],
  ["asthma_heart", "Asthma or heart condition", "Asthma or heart"],
  ["pregnant", "Pregnant"],
].map(([value, label, short]) => ({ value, label, short, hint: `PM2.5 limit ${LIMITS[value]}`, icon: <PersonIcon type={value} /> }));

export default function FamilyStep({ form, update, errors }) {
  const { people, plans } = form;
  const fresh = useRef(null); // the person just added, so typing can start straight away
  const change = (id, patch) => update({ people: people.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const add = () => {
    fresh.current = nextId("p", people);
    update({ people: [...people, { id: fresh.current, name: "", type: "healthy_adult" }] });
  };
  const remove = (id) =>
    update({
      people: people.filter((p) => p.id !== id),
      plans: plans.map((a) => ({ ...a, people: a.people.filter((x) => x !== id) })),
    });

  return (
    <section className="step step-family" aria-labelledby="step-family">
      <h2 id="step-family">Family</h2>
      <ul className="people">
        {people.map((p, i) => (
          <li key={p.id} className="person">
            <input
              className="person-name"
              value={p.name}
              maxLength={30}
              autoComplete="off"
              autoFocus={fresh.current === p.id}
              placeholder="Name"
              aria-label={`Name of person ${i + 1}`}
              aria-invalid={Boolean(errors[p.id])}
              aria-describedby={errors[p.id] ? `err-${p.id}` : undefined}
              onChange={(e) => change(p.id, { name: e.target.value })}
            />
            <Dropdown
              className="person-type"
              label={`${p.name || `Person ${i + 1}`} is a`}
              value={p.type}
              options={TYPES}
              onChange={(type) => change(p.id, { type })}
            />
            <button type="button" className="button-icon" onClick={() => remove(p.id)} aria-label={`Remove ${p.name || `person ${i + 1}`}`} title="Remove">
              <CloseIcon />
            </button>
            {errors[p.id] && (
              <p className="error" id={`err-${p.id}`}>
                {errors[p.id]}
              </p>
            )}
          </li>
        ))}
      </ul>
      {errors.people && (
        <p className="error" role="alert">
          {errors.people}
        </p>
      )}
      <button type="button" className="button-add" onClick={add} disabled={people.length >= MAX_ITEMS}>
        <PlusIcon /> Add a person
      </button>
      {!IS_MOCK && <p className="note">Nothing is saved on our servers unless you make a share link. Nicknames work fine.</p>}
    </section>
  );
}

import { useState } from "react";
import { CITIES } from "../lib/cities.js";
import { findLocation } from "../lib/findLocation.js";
import Dropdown from "./Dropdown.jsx";
import { PinIcon, TargetIcon } from "./icons.jsx";

/** The city dropdown, on the opening screen and in the form. Both show the same choice. */
export default function CityPicker({ id, label, location, onPick, disabled, className, align }) {
  const [state, setState] = useState({ busy: false, error: "" });
  const choose = async (value) => {
    setState({ busy: false, error: "" });
    if (value !== "locate") return onPick(CITIES.find((c) => c.name === value) || location);
    setState({ busy: true, error: "" });
    try {
      onPick(await findLocation());
      setState({ busy: false, error: "" });
    } catch (e) {
      setState({ busy: false, error: e.message });
    }
  };
  const known = CITIES.some((c) => c.name === location.name);
  const options = [
    ...(known ? [] : [{ value: location.name, label: location.name }]),
    { value: "locate", label: known ? "Use my location" : "Find my location again", icon: <TargetIcon /> },
    ...CITIES.map((c) => ({ value: c.name, label: c.name })),
  ];
  return (
    <div className="place">
      <Dropdown id={id} label={label} className={className} align={align} icon={<PinIcon />} value={location.name} options={options} disabled={disabled || state.busy} onChange={choose} />
      {state.busy && <p role="status">Finding you…</p>}
      {state.error && (
        <p className="place-error" role="alert">
          {state.error}
        </p>
      )}
    </div>
  );
}

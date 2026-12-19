import { useEffect, useId, useRef, useState } from "react";
import { CITIES } from "../lib/cities.js";
import { findLocation } from "../lib/findLocation.js";
import { kmBetween, placeLabel, searchPlaces } from "../lib/geocode.js";
import { CheckIcon, ChevronIcon, PinIcon, SearchIcon, TargetIcon } from "./icons.jsx";

/**
 * Where the family is, on the opening screen and in the form. It opens with a box to type
 * an area ("Dwarka", "Indirapuram"); below it, "Use my location" and the main cities.
 */
export default function CityPicker({ id, label = "Place", location, onPick, disabled, className = "", align = "left" }) {
  const auto = useId();
  const base = id || auto;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState({ q: "", results: [], error: "" });
  const [active, setActive] = useState(0);
  const [state, setState] = useState({ busy: false, error: "" });
  const root = useRef(null);
  const input = useRef(null);

  const q = query.trim();
  const searching = q.length >= 2;

  useEffect(() => {
    if (!open) return undefined;
    input.current?.focus();
    const away = (e) => !root.current.contains(e.target) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  useEffect(() => {
    if (!searching) return undefined;
    const control = new AbortController();
    const timer = setTimeout(() => {
      searchPlaces(q, control.signal)
        .then((results) => setFound({ q, results, error: "" }))
        .catch((e) => !control.signal.aborted && setFound({ q, results: [], error: e.message }));
    }, 250);
    return () => {
      clearTimeout(timer);
      control.abort();
    };
  }, [q, searching]);

  const locate = async () => {
    setState({ busy: true, error: "" });
    try {
      onPick(await findLocation());
      setState({ busy: false, error: "" });
    } catch (e) {
      setState({ busy: false, error: e.message });
    }
  };

  // The rows shown: matches while typing, otherwise "Use my location" and the cities.
  const lower = q.toLowerCase();
  const rows = searching
    ? [
        ...CITIES.filter((c) => c.name.toLowerCase().startsWith(lower)).map((c) => ({ key: `c-${c.name}`, label: c.name, place: c })),
        ...(found.q === q ? found.results : [])
          // Skip a match that is one of the cities already listed above.
          .filter((p) => !CITIES.some((c) => c.name === p.name && kmBetween(c, p) < 15))
          .map((p) => ({ key: `g-${p.name}-${p.lat}`, label: p.name, hint: p.detail, place: { name: placeLabel(p), lat: p.lat, lon: p.lon } })),
      ]
    : [
        { key: "locate", label: CITIES.some((c) => c.name === location.name) ? "Use my location" : "Find my location again", icon: <TargetIcon />, locate: true },
        ...CITIES.map((c) => ({ key: `c-${c.name}`, label: c.name, place: c })),
      ];

  const close = () => {
    setOpen(false);
    setQuery("");
    setActive(0);
  };
  const choose = (row) => {
    close();
    if (row.locate) return locate();
    if (row.place.name !== location.name || row.place.lat !== location.lat) onPick(row.place);
  };
  const toggle = () => {
    if (open) return close();
    setState((s) => ({ ...s, error: "" }));
    setOpen(true);
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, rows.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && rows[active]) {
      e.preventDefault();
      choose(rows[active]);
    }
  };

  const status = !searching
    ? ""
    : found.error && found.q === q
      ? found.error
      : found.q !== q
        ? "Searching…"
        : rows.length === 0
          ? "No place in India by that name. Try a nearby area or town."
          : "";

  return (
    <div className="place">
      <div ref={root} className={`dropdown ${className}`} data-open={open || undefined}>
        <button
          type="button"
          id={base}
          className="dropdown-button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`${label}: ${location.name}. Change`}
          disabled={disabled || state.busy}
          onClick={toggle}
        >
          <PinIcon />
          <span className="dropdown-value">{location.name}</span>
          <ChevronIcon />
        </button>
        {open && (
          <div className={`dropdown-list place-panel dropdown-${align}`} role="dialog" aria-label="Choose your place">
            <div className="place-search-box">
              <SearchIcon />
              <input
                ref={input}
                type="search"
                role="combobox"
                aria-expanded={rows.length > 0}
                aria-controls={`${base}-list`}
                aria-activedescendant={rows[active] ? `${base}-${active}` : undefined}
                aria-label="Type your area, town or city"
                placeholder="Type your area, e.g. Dwarka"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onKeyDown}
                autoComplete="off"
                enterKeyHint="search"
                maxLength={60}
              />
            </div>
            <ul id={`${base}-list`} role="listbox" aria-label="Places">
              {rows.map((row, i) => {
                const selected = !row.locate && row.place.name === location.name;
                return (
                  <li
                    key={row.key}
                    id={`${base}-${i}`}
                    role="option"
                    aria-selected={selected}
                    className={i === active ? "is-active" : undefined}
                    onPointerMove={() => i !== active && setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(row)}
                  >
                    {row.icon || <PinIcon />}
                    <span>
                      {row.label}
                      {row.hint && <small>{row.hint}</small>}
                    </span>
                    {selected && <CheckIcon />}
                  </li>
                );
              })}
            </ul>
            {status && (
              <p className="place-search-status" role="status">
                {status}
              </p>
            )}
          </div>
        )}
      </div>
      {state.busy && <p role="status">Finding you…</p>}
      {state.error && (
        <p className="place-error" role="alert">
          {state.error}
        </p>
      )}
    </div>
  );
}

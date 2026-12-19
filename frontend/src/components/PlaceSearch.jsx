import { useEffect, useId, useRef, useState } from "react";
import { placeLabel, searchPlaces } from "../lib/geocode.js";
import { SearchIcon } from "./icons.jsx";

/** Type an area, town or city; pick one of the matches. Uses the arrow keys and Enter too. */
export default function PlaceSearch({ onPick, onClose, dark = false }) {
  const [query, setQuery] = useState("");
  const [state, setState] = useState({ q: "", results: [], error: "" });
  const [active, setActive] = useState(0);
  const input = useRef(null);
  const listId = useId();

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return undefined;
    const control = new AbortController();
    const timer = setTimeout(() => {
      searchPlaces(q, control.signal)
        .then((results) => {
          setState({ q, results, error: "" });
          setActive(0);
        })
        .catch((e) => !control.signal.aborted && setState({ q, results: [], error: e.message }));
    }, 250);
    return () => {
      clearTimeout(timer);
      control.abort();
    };
  }, [query]);

  const q = query.trim();
  const results = state.q === q ? state.results : [];
  const loading = q.length >= 2 && state.q !== q;
  const pick = (p) => onPick({ name: placeLabel(p), lat: p.lat, lon: p.lon });

  const onKey = (e) => {
    if (e.key === "Escape") onClose?.();
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && results[active]) {
      e.preventDefault();
      pick(results[active]);
    }
  };

  return (
    <div className={`place-search ${dark ? "place-search-dark" : ""}`}>
      <div className="place-search-box">
        <SearchIcon />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={listId}
          aria-activedescendant={results.length ? `${listId}-${active}` : undefined}
          aria-label="Your area, town or city"
          placeholder="Your area, e.g. Dwarka or Indirapuram"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
          autoComplete="off"
          maxLength={60}
        />
        <button type="button" className="button-quiet place-search-close" onClick={onClose}>
          Cancel
        </button>
      </div>
      {results.length > 0 && (
        <ul id={listId} role="listbox" className="place-results">
          {results.map((p, i) => (
            <li
              key={`${p.name}${p.detail}${p.lat}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "is-active" : undefined}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(p)}
            >
              <b>{p.name}</b>
              {p.detail && <span>{p.detail}</span>}
            </li>
          ))}
        </ul>
      )}
      <p className="place-search-status" role="status">
        {state.error && state.q === q
          ? state.error
          : loading
            ? "Searching…"
            : q.length >= 2 && !results.length
              ? "No place in India by that name. Try a nearby area or town."
              : ""}
      </p>
    </div>
  );
}

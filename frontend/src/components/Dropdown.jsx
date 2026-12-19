import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CheckIcon, ChevronIcon } from "./icons.jsx";
import ListSnow from "./ListSnow.jsx";

/**
 * The one dropdown used everywhere. Options are { value, label, short?, hint?, icon? }.
 * Click or tap, or use the keyboard: arrows, Home, End, Enter, Escape, or type to jump ("7", "pat").
 */
export default function Dropdown({ id, value, options, onChange, label, icon, disabled, className = "", align = "left" }) {
  const auto = useId();
  const base = id || auto;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [up, setUp] = useState(false);
  const root = useRef(null);
  const list = useRef(null);
  const typed = useRef({ text: "", at: 0 });
  const selected = options.findIndex((o) => o.value === value);
  const current = options[selected];

  const show = () => {
    const r = root.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    setUp(below < 300 && r.top > below);
    setActive(Math.max(0, selected));
    setOpen(true);
  };
  const pick = (i) => {
    setOpen(false);
    if (options[i] && options[i].value !== value) onChange(options[i].value);
  };

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => !root.current.contains(e.target) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  // Open with the chosen option in the middle; then keep the highlighted one in view.
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    const box = list.current;
    const row = open && box?.children[active];
    if (row) {
      const middle = row.offsetTop - (box.clientHeight - row.offsetHeight) / 2;
      if (!wasOpen.current) box.scrollTop = middle;
      else if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop - 6;
      else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight + 6;
    }
    wasOpen.current = open;
  }, [open, active]);

  const jumpTo = (key) => {
    const now = Date.now();
    const text = (now - typed.current.at < 900 ? typed.current.text : "") + key.toLowerCase();
    typed.current = { text, at: now };
    const i = options.findIndex((o) => o.label.toLowerCase().startsWith(text));
    if (i >= 0) setActive(i);
  };

  const onKeyDown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const typing = Date.now() - typed.current.at < 900 && typed.current.text;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show();
      } else if (e.key.length === 1) {
        show();
        jumpTo(e.key);
      }
      return;
    }
    const last = options.length - 1;
    const moves = { ArrowDown: Math.min(active + 1, last), ArrowUp: Math.max(active - 1, 0), Home: 0, End: last };
    if (e.key in moves) {
      e.preventDefault();
      setActive(moves[e.key]);
    } else if (e.key === "Enter" || (e.key === " " && !typing)) {
      e.preventDefault();
      pick(active);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (e.key.length === 1) {
      e.preventDefault();
      jumpTo(e.key);
    }
  };

  return (
    <div ref={root} className={`dropdown ${className}`} data-open={open || undefined}>
      <button
        type="button"
        id={base}
        className="dropdown-button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${base}-list` : undefined}
        aria-activedescendant={open ? `${base}-${active}` : undefined}
        aria-label={label ? `${label}: ${current?.label ?? ""}` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        {icon || current?.icon}
        <span className="dropdown-value">{current?.short || current?.label}</span>
        <ChevronIcon />
      </button>
      {open && (
        <div className={`dropdown-pop dropdown-${align} ${up ? "dropdown-up" : ""}`}>
        <ul ref={list} id={`${base}-list`} role="listbox" aria-label={label} className="dropdown-list">
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${base}-${i}`}
              role="option"
              aria-selected={i === selected}
              className={i === active ? "is-active" : undefined}
              onPointerMove={() => i !== active && setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
            >
              {o.icon}
              <span>
                {o.label}
                {o.hint && <small>{o.hint}</small>}
              </span>
              {i === selected && <CheckIcon />}
            </li>
          ))}
        </ul>
        <ListSnow list={list} active={active} />
        </div>
      )}
    </div>
  );
}

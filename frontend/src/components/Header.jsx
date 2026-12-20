import { useRef, useState } from "react";
import { IS_MOCK } from "../api.js";
import { Logo } from "./icons.jsx";
import Tour from "./Tour.jsx";

/** `onHome` takes the person to the opening screen. */
export default function Header({ disabled, tagline = true, home = "/", onHome }) {
  const [touring, setTouring] = useState(false);
  const helpButton = useRef(null);
  const closeTour = () => {
    setTouring(false);
    helpButton.current?.focus();
  };
  return (
    <header className="header">
      <a
        className="brand"
        href={home}
        title="Go to the home screen"
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return; // a new tab still works
          e.preventDefault();
          if (!disabled) onHome?.();
        }}
      >
        <Logo />
        <div>
          <h1>Saaf Saans</h1>
          {tagline && <p>Your day, rescheduled around the smog.</p>}
        </div>
      </a>
      <div className="header-tools">
        {IS_MOCK && <span className="badge-mock">Demo data</span>}
        <button
          ref={helpButton}
          type="button"
          className="button-help"
          onClick={() => setTouring(true)}
          aria-haspopup="dialog"
          disabled={disabled}
        >
          <span aria-hidden="true">?</span> Help
        </button>
      </div>
      {touring && <Tour onClose={closeTour} />}
    </header>
  );
}

import { useRef, useState } from "react";
import { IS_MOCK } from "../api.js";
import { Logo } from "./icons.jsx";
import Tour from "./Tour.jsx";

export default function Header({ replay, onReplay, disabled, tagline = true }) {
  const [touring, setTouring] = useState(false);
  const helpButton = useRef(null);
  const closeTour = () => {
    setTouring(false);
    helpButton.current?.focus();
  };
  return (
    <header className="header">
      <div className="brand">
        <Logo />
        <div>
          <h1>Saaf Saans</h1>
          {tagline && <p>Your day, rescheduled around the smog.</p>}
        </div>
      </div>
      <div className="header-tools">
        {IS_MOCK && <span className="badge-mock">Mock data</span>}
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
        <label className="switch">
          <input type="checkbox" role="switch" checked={replay} disabled={disabled} onChange={(e) => onReplay(e.target.checked)} />
          <span className="switch-track" aria-hidden="true" />
          Demo replay
        </label>
      </div>
      {touring && <Tour onClose={closeTour} />}
    </header>
  );
}

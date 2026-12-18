import { IS_MOCK } from "../api.js";
import { Logo } from "./icons.jsx";

export default function Header({ replay, onReplay, disabled, tagline = true }) {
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
        <label className="switch">
          <input type="checkbox" role="switch" checked={replay} disabled={disabled} onChange={(e) => onReplay(e.target.checked)} />
          <span className="switch-track" aria-hidden="true" />
          Demo replay
        </label>
      </div>
    </header>
  );
}

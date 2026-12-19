import { CATEGORY_HI, t } from "../lib/i18n.js";
import { airCategory, airColor, dropPercent } from "../lib/summary.js";
import { calendarHref } from "../lib/calendar.js";
import { formatTime, friendlyTimes } from "../lib/time.js";
import { ChevronIcon } from "./icons.jsx";
import LanguagePick from "./LanguagePick.jsx";
import VoiceButton from "./VoiceButton.jsx";

/** Usual time vs new time, as two bars: the drop is visible at a glance. */
function Compare({ plan }) {
  const drop = dropPercent(plan);
  if (drop === null) return null;
  const before = plan.original_avg_pm2_5;
  const after = plan.avg_pm2_5;
  const scale = Math.max(120, before);
  const rows = [
    { time: plan.original_start, pm: before, label: "usual" },
    { time: plan.suggested_start, pm: after, label: "new" },
  ];
  return (
    <div className="compare" role="img" aria-label={`PM2.5 about ${Math.round(before)} at ${formatTime(plan.original_start)}, about ${Math.round(after)} at ${formatTime(plan.suggested_start)}: ${drop}% less.`}>
      {rows.map((r) => (
        <div key={r.label} className={`compare-row compare-${r.label} air-${airColor(r.pm)}`} aria-hidden="true">
          <span className="compare-time">{formatTime(r.time)}</span>
          <span className="compare-track">
            <span className="compare-bar" style={{ "--w": r.pm / scale, "--from-w": before / scale }} />
          </span>
          <span className="compare-value">
            {Math.round(r.pm)} <small>{airCategory(r.pm)}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

/** The safe times the rules offered, and which one was picked: the AI can only choose from these. */
function WhySafe({ plan }) {
  const options = plan.options || [];
  if (!options.length) return null;
  const verdict = { good: "within the ideal level", ok: "within the limit", unsafe: "above the limit" };
  return (
    <details className="why-safe">
      <summary>
        Why this time? <ChevronIcon />
      </summary>
      <p className="note">
        Fixed rules scored every start time against {plan.people.join(" and ")}'s limit of {plan.limit} µg/m³ and offered these.{" "}
        {plan.reason_source === "agent"
          ? "Nova Lite picked one, and code checked every time and number in its reason against this list."
          : "The rules picked the cleanest that fits."}
      </p>
      <ul>
        {options.map((o) => (
          <li key={o.start} className={o.start === plan.suggested_start ? "why-picked" : undefined}>
            <b>
              {formatTime(o.start)} to {formatTime(o.end)}
            </b>
            <span className={`dot air-${o.color}`} aria-hidden="true" />
            {Math.round(o.avg_pm2_5)} µg/m³, {verdict[o.verdict] || o.verdict}
            {o.start === plan.suggested_start && <em> (picked)</em>}
          </li>
        ))}
      </ul>
    </details>
  );
}

export default function PlanCard({ plan, activity, plans, lang, onLang, date, ui = "en", place = "" }) {
  const tx = t(ui);
  if (plan.error) {
    return (
      <li className="card">
        <h3>{activity}</h3>
        <p className="reason">{plan.error || "No forecast fits this plan's window. Edit the plan and give it a wider window."}</p>
      </li>
    );
  }

  const indoors = plan.status === "indoor_swap";
  const moved = plan.status === "moved" && plan.original_start !== plan.suggested_start;

  return (
    <li className="card">
      <div className="card-top">
        <h3>
          {plan.activity} <span>{plan.people.join(", ")}</span>
        </h3>
        <span className={`status status-${plan.status}`}>{tx.status[plan.status]}</span>
      </div>
      <p className={`chosen-by chosen-${plan.reason_source === "agent" ? "agent" : "rules"}`}>
        {plan.reason_source === "agent" ? tx.chosenAgent : tx.chosenRules}
      </p>
      <p className="times">
        {(moved || indoors) && plan.original_start && (
          <>
            <s>
              <span className="sr-only">Was </span>
              {tx.time(plan.original_start)}
            </s>
            <svg viewBox="0 0 28 12" width="28" height="12" aria-hidden="true">
              <path d="M1 6h24M20 1.500 25.500 6 20 10.500" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="sr-only">now </span>
          </>
        )}
        <strong>{indoors ? tx.indoors : tx.time(plan.suggested_start)}</strong>
        {!indoors && <span className="until">{tx.until(plan.suggested_end)}</span>}
      </p>
      {ui === "hi" && plan.line_hi ? (
        <p className="reason" lang="hi">{plan.line_hi}</p>
      ) : (
        <p className="reason">{friendlyTimes(plan.reason)}</p>
      )}
      <Compare plan={plan} />
      {dropPercent(plan) === null && (
      <p className="air-line">
        <span className={`dot air-${plan.color}`} aria-hidden="true" />
        {tx.air(ui === "hi" ? CATEGORY_HI[plan.category] || plan.category : plan.category, Math.round(plan.avg_pm2_5), indoors)}
      </p>
      )}
      {plan.people.length > 0 && (
        <div className="voice-row">
          <VoiceButton
            plans={plans}
            person={plan.people[0]}
            lang={lang}
            date={date}
            label={tx.playFor(plan.people[0])}
            className="voice-card"
          />
          {onLang && <LanguagePick name={`voice-lang-${plan.id}`} lang={lang} onChange={onLang} className="segmented-light segmented-small" />}
        </div>
      )}
      {!indoors && plan.suggested_start && (
        <a className="button-quiet calendar-link" href={calendarHref(plan, date, place)} download={`${plan.activity.replace(/[^\w ]+/g, "").trim() || "plan"}.ics`}>
          Add to calendar
        </a>
      )}
      <WhySafe plan={plan} />
    </li>
  );
}

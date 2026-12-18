import { otherGoodTimes, STATUS_LABELS } from "../lib/summary.js";
import { formatTime, friendlyTimes } from "../lib/time.js";

export default function PlanCard({ plan, activity }) {
  if (plan.error) {
    return (
      <li className="card">
        <h3>{activity}</h3>
        <p className="reason">No forecast fits this plan's window. Edit the plan and give it a wider window.</p>
      </li>
    );
  }

  const others = otherGoodTimes(plan);
  const indoors = plan.status === "indoor_swap";
  const moved = plan.status === "moved" && plan.original_start !== plan.suggested_start;

  return (
    <li className="card">
      <div className="card-top">
        <h3>
          {plan.activity} <span>{plan.people.join(", ")}</span>
        </h3>
        <span className={`status status-${plan.status}`}>{STATUS_LABELS[plan.status]}</span>
      </div>
      <p className="times">
        {(moved || indoors) && plan.original_start && (
          <>
            <s>
              <span className="sr-only">Was </span>
              {formatTime(plan.original_start)}
            </s>
            <svg viewBox="0 0 28 12" width="28" height="12" aria-hidden="true">
              <path d="M1 6h24M20 1.500 25.500 6 20 10.500" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="sr-only">now </span>
          </>
        )}
        <strong>{indoors ? "Indoors" : formatTime(plan.suggested_start)}</strong>
        {!indoors && <span className="until">until {formatTime(plan.suggested_end)}</span>}
      </p>
      <p className="reason">{friendlyTimes(plan.reason)}</p>
      <p className="air-line">
        <span className={`dot air-${plan.color}`} aria-hidden="true" />
        {plan.category}, {Math.round(plan.avg_pm2_5)} µg/m³ {indoors ? "outdoors at the cleanest time" : "on average"}
      </p>
      {!indoors && others.length > 0 && (
        <details>
          <summary>Other good times</summary>
          <ul>
            {others.map((o) => (
              <li key={o.start}>
                <b>
                  {formatTime(o.start)} to {formatTime(o.end)}
                </b>
                <span className={`dot air-${o.color}`} aria-hidden="true" />
                {o.category}, {Math.round(o.avg_pm2_5)} µg/m³
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

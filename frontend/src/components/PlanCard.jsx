import { lineHi, t } from "../lib/i18n.js";
import { airCategory, airColor, dropPercent, otherGoodTimes } from "../lib/summary.js";
import { friendlyTimes } from "../lib/time.js";
import { ChevronIcon } from "./icons.jsx";
import VoiceButton from "./VoiceButton.jsx";

/** Usual time vs new time, as two bars: the drop is visible at a glance. */
function Compare({ plan, tx }) {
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
    <div className="compare" role="img" aria-label={tx.compare(plan.original_start, plan.suggested_start, Math.round(before), Math.round(after), drop)}>
      {rows.map((r) => (
        <div key={r.label} className={`compare-row compare-${r.label} air-${airColor(r.pm)}`} aria-hidden="true">
          <span className="compare-time">{tx.chart.time(r.time)}</span>
          <span className="compare-track">
            <span className="compare-bar" style={{ "--w": r.pm / scale, "--from-w": before / scale }} />
          </span>
          <span className="compare-value">
            {Math.round(r.pm)} <small>{tx.category(airCategory(r.pm))}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

export default function PlanCard({ plan, activity, plans, lang, date, ui = "en" }) {
  const tx = t(ui);
  if (plan.error) {
    return (
      <li className="card">
        <h3>{tx.activity(activity)}</h3>
        <p className="reason">{ui === "hi" ? tx.noPlan : plan.error || tx.noPlan}</p>
      </li>
    );
  }

  const others = otherGoodTimes(plan);
  const agent = plan.reason_source === "agent";
  const indoors = plan.status === "indoor_swap";
  const moved = plan.status === "moved" && plan.original_start !== plan.suggested_start;

  return (
    <li className="card">
      <div className="card-top">
        <h3>
          {tx.activity(plan.activity)} <span>{plan.people.map(tx.person).join(", ")}</span>
        </h3>
        <span className={`status status-${plan.status}`}>{tx.status[plan.status]}</span>
      </div>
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
        <p className="reason" lang="hi">{lineHi(plan)}</p>
      ) : (
        <p className="reason">{friendlyTimes(plan.reason)}</p>
      )}
      <Compare plan={plan} tx={tx} />
      {agent && <p className="chosen-by chosen-agent">{tx.chosenAgent}</p>}
      <div className="card-foot">
        {plan.people.length > 0 && (
          <VoiceButton plans={plans} person={plan.people[0]} lang={lang} date={date} label={tx.playFor(plan.people[0])} className="voice-card" ui={ui} />
        )}
        <details className="why">
          <summary>
            {tx.why} <ChevronIcon />
          </summary>
          <div className="why-body">
            <p className="air-line">
              <span className={`dot air-${plan.color}`} aria-hidden="true" />
              {tx.air(tx.category(plan.category), Math.round(plan.avg_pm2_5), indoors)}
            </p>
            {plan.limit && <p>{tx.limit(plan.limit)}</p>}
            <p>{agent ? tx.whyAgent : tx.whyRules}</p>
            {!indoors && others.length > 0 && (
              <>
                <h4>{tx.others}</h4>
                <ul>
                  {others.map((o) => (
                    <li key={o.start}>
                      <b>{tx.chart.range(o.start, o.end)}</b>
                      <span className={`dot air-${o.color}`} aria-hidden="true" />
                      {tx.category(o.category)}, {Math.round(o.avg_pm2_5)} µg/m³
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </details>
      </div>
    </li>
  );
}

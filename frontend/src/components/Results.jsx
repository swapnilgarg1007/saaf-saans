import { useEffect, useRef } from "react";
import { IS_MOCK } from "../api.js";
import { summarise } from "../lib/summary.js";
import { formatDate } from "../lib/time.js";
import AskChat from "./AskChat.jsx";
import PlanCard from "./PlanCard.jsx";
import Timeline from "./Timeline.jsx";

/** Say so plainly whenever the numbers aren't the live forecast the user asked for. */
function forecastNotice(request, result) {
  const day = formatDate(result.date);
  if (IS_MOCK) return "Mock data: this is always the saved result for Meera's family in Delhi. Your own entries aren't used.";
  if (request.replay) return `Demo replay: a real Delhi forecast saved on 18 December 2026, for ${day}.`;
  if (result.source.includes("saved forecast")) {
    return `The live forecast isn't available. These numbers are a saved Delhi forecast for ${day}, not ${request.location.name}. Don't plan a real day with them.`;
  }
  if (result.date !== request.date) return `There's no forecast for ${formatDate(request.date)} yet. This is ${day}.`;
  return "";
}

export default function Results({ request, result, onEdit }) {
  const heading = useRef(null);
  useEffect(() => {
    heading.current.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, []);

  const notice = forecastNotice(request, result);
  const names = Object.fromEntries(request.plans.map((p) => [p.id, p.activity]));
  const byAgent = result.plans.some((p) => p.reason_source === "agent");

  return (
    <main className="results">
      <div className="results-head">
        <div>
          <h2 ref={heading} tabIndex={-1}>
            {summarise(result.plans)}
          </h2>
          <p>
            {result.location.name}, {formatDate(result.date)}
          </p>
        </div>
        <button type="button" className="button-quiet" onClick={onEdit}>
          Edit plans
        </button>
      </div>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <Timeline timeline={result.timeline} plans={result.plans} />
      <div className="results-body">
        <section aria-label="Your plans">
          <ul className="cards">
            {result.plans.map((p) => (
              <PlanCard key={p.id} plan={p} activity={names[p.id] || "Plan"} />
            ))}
          </ul>
          <p className="note">
            {byAgent
              ? "Fixed rules scored the air. Amazon Nova Lite chose between the safe times and wrote the reasons."
              : "Fixed rules scored the air, chose these times and wrote the reasons."}
          </p>
        </section>
        <AskChat request={request} plans={result.plans} />
      </div>
    </main>
  );
}

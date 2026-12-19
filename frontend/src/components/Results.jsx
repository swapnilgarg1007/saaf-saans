import { useEffect, useRef, useState } from "react";
import { IS_MOCK } from "../api.js";
import { smogAvoided, smogAvoidedLine, summarise } from "../lib/summary.js";
import { stationNote } from "../lib/station.js";
import { formatDate } from "../lib/time.js";
import AskChat from "./AskChat.jsx";
import PlanCard from "./PlanCard.jsx";
import ShareBar from "./ShareBar.jsx";
import Timeline from "./Timeline.jsx";
import VoiceButton from "./VoiceButton.jsx";

/** Say so plainly whenever the numbers aren't the live forecast the user asked for. */
function forecastNotice(request, result) {
  const day = formatDate(result.date);
  if (IS_MOCK) return "Mock data: this is always the saved result for Meera's family in Delhi. Your own entries aren't used.";
  if (request.replay) return `Demo replay: a real Delhi forecast saved on 18 December 2026, for ${day}.`;
  if (result.source.includes("saved forecast")) {
    const place = request.location?.name || "";
    const elsewhere = place && !/^delhi$/i.test(place.trim()) ? `, not ${place}` : "";
    return `The live forecast isn't available right now, so these numbers are a saved Delhi forecast for ${day}${elsewhere}. Don't plan a real day with them.`;
  }
  if (result.date !== request.date) return `There's no forecast for ${formatDate(request.date)} yet. This is ${day}.`;
  return "";
}

export default function Results({ request, result, onEdit, shared = false, expiresAt }) {
  const heading = useRef(null);
  useEffect(() => {
    heading.current.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, []);

  const [lang, setLang] = useState("hi");
  const notice = forecastNotice(request, result);
  const scored = result.plans.filter((p) => !p.error);
  const names = Object.fromEntries(request.plans.map((p) => [p.id, p.activity]));
  const byAgent = result.plans.some((p) => p.reason_source === "agent");
  const avoided = smogAvoided(result.plans);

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
          {shared ? "Plan your own day" : "Edit plans"}
        </button>
      </div>
      {avoided && (
        <section className="avoided" aria-label="Smog avoided">
          <p className="avoided-num">
            <span className="avoided-from">{avoided.before}</span>
            <span aria-hidden="true"> → </span>
            <span className="avoided-to">{avoided.after}</span>
            <span className="avoided-unit"> µg/m³·h</span>
          </p>
          <div>
            <p className="avoided-head">
              Smog avoided: {avoided.pct}% less PM2.5 breathed outdoors
            </p>
            <p className="note">
              {smogAvoidedLine(avoided)} Exposure is the PM2.5 level times the hours spent outside, before and after the moves.
            </p>
          </div>
        </section>
      )}
      {shared && (
        <p className="notice" role="status">
          Someone in your family shared this plan with you.
          {expiresAt ? ` It's kept until ${new Date(expiresAt * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}.` : ""}
        </p>
      )}
      {scored.length > 0 && (
        <div className="listen">
          <div className="listen-text">
            <h3>Hear the plan</h3>
            <p>For family members who'd rather listen than read. Spoken by Amazon Polly.</p>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Voice language">
            {[
              ["hi", "हिंदी"],
              ["en", "English"],
            ].map(([value, label]) => (
              <label key={value}>
                <input type="radio" name="voice-lang" value={value} checked={lang === value} onChange={() => setLang(value)} />
                <span lang={value}>{label}</span>
              </label>
            ))}
          </div>
          <VoiceButton plans={scored} lang={lang} date={result.date} label="Play for the whole family" className="voice-family" />
        </div>
      )}
      {!shared && result.share_id && <ShareBar result={result} />}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {result.station && (
        <p className="notice notice-station" role="status">
          {stationNote(result.station)}
        </p>
      )}
      <Timeline timeline={result.timeline} plans={result.plans} />
      <div className="results-body">
        <section aria-label="Your plans">
          <ul className="cards">
            {result.plans.map((p) => (
              <PlanCard key={p.id} plan={p} activity={names[p.id] || "Plan"} plans={scored} lang={lang} date={result.date} />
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

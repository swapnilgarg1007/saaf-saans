import { useEffect, useRef, useState } from "react";
import { IS_MOCK } from "../api.js";
import { smogAvoided, smogAvoidedLine, summarise } from "../lib/summary.js";
import { formatDate } from "../lib/time.js";
import { summaryHi, t } from "../lib/i18n.js";
import AskChat from "./AskChat.jsx";
import LanguagePick from "./LanguagePick.jsx";
import PlanCard from "./PlanCard.jsx";
import DataSource from "./DataSource.jsx";
import ShareBar from "./ShareBar.jsx";
import Timeline from "./Timeline.jsx";
import VoiceButton from "./VoiceButton.jsx";

/** Say so plainly whenever the numbers aren't the live forecast the user asked for. */
function forecastNotice(request, result) {
  const day = formatDate(result.date);
  if (IS_MOCK) return `Demo data: the saved result for Meera's family in Delhi on ${day}, from a real forecast saved on 18 December 2026. Your own entries and chosen day aren't used.`;
  if (request.replay) return `Saved demo day: a real Delhi forecast saved on 18 December 2026, for ${day}.`;
  if (result.date !== request.date) return `There's no forecast for ${formatDate(request.date)} yet. This is ${day}.`;
  return "";
}

export default function Results({ request, result, onEdit, onShared, shared = false, expiresAt, offline = false }) {
  const heading = useRef(null);
  useEffect(() => {
    heading.current.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, []);

  // The shared page usually goes to Papa or Dadi, so it opens in Hindi. One switch sets the page and the voice.
  const [ui, setUi] = useState(shared ? "hi" : "en");
  const [voiceLang, setVoiceLang] = useState("hi");
  const lang = shared ? ui : voiceLang;
  const setLang = shared ? setUi : setVoiceLang;
  const tx = t(ui);
  const notice = offline
    ? "No internet right now, so this is the copy saved on this phone. Voice needs a connection."
    : forecastNotice(request, result);
  const scored = result.plans.filter((p) => !p.error);
  // On a shared plan, each person can play their own part straight from the top of the page.
  const people = [...new Set(scored.flatMap((p) => p.people || []))];
  const names = Object.fromEntries(request.plans.map((p) => [p.id, p.activity]));
  const byAgent = result.plans.some((p) => p.reason_source === "agent");
  const avoided = smogAvoided(result.plans);

  const cards = (
    <section aria-label="Your plans" className="plans-section">
      <ul className="cards">
        {result.plans.map((p) => (
          <PlanCard key={p.id} plan={p} activity={names[p.id] || "Plan"} plans={scored} lang={lang} onLang={setLang} date={result.date} ui={ui} place={result.location?.name} />
        ))}
      </ul>
      <p className="note">
        {byAgent
          ? "Fixed rules scored the air. On cards marked \"Chosen by Nova Lite\", Amazon Nova Lite chose between the safe times and wrote the reason; the rest were chosen and written by the rules."
          : "Fixed rules scored the air, chose these times and wrote the reasons."}
      </p>
    </section>
  );

  return (
    <main className="results" lang={ui === "hi" ? "hi" : undefined}>
      <div className="results-head">
        <div>
          <h2 ref={heading} tabIndex={-1}>
            {ui === "hi" ? summaryHi(result.plans, result.date) : summarise(result.plans)}
          </h2>
          <p>
            {result.location.name}, {tx.date(result.date)}
          </p>
        </div>
        <div className="results-actions">
          {shared && <LanguagePick name="ui-lang" lang={ui} onChange={setUi} label={tx.uiLang} />}
          <button type="button" className="button-quiet" onClick={onEdit}>
            {shared ? tx.ownDay : tx.edit}
          </button>
        </div>
      </div>
      {shared && (
        <p className="notice" role="status">
          {tx.sharedWith}
          {expiresAt ? tx.keptUntil(new Date(expiresAt * 1000).toLocaleDateString(ui === "hi" ? "hi-IN" : "en-IN", { day: "numeric", month: "long" })) : ""}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <Timeline timeline={result.timeline} plans={result.plans} request={request} />
      <div className="results-body">
        {cards}
        <AskChat request={request} plans={result.plans} />
        <DataSource location={result.location} station={result.station || null} checked replay={Boolean(request.replay)} />
      </div>
      <div className={`glance ${shared ? "is-shared" : ""}`}>
        {avoided && (
          <section className="avoided" aria-label="Smog avoided">
            <p className="avoided-num">
              <span className="avoided-from">{avoided.before}</span>
              <span aria-hidden="true"> → </span>
              <span className="avoided-to">{avoided.after}</span>
              <span className="avoided-unit"> µg/m³·h</span>
            </p>
            <div>
              <p className="avoided-head">{avoided.pct}% less PM2.5 breathed outdoors</p>
              <p className="note">
                {smogAvoidedLine(avoided)} Exposure is the PM2.5 level times the hours spent outside, before and after the moves.
              </p>
            </div>
          </section>
        )}
        {scored.length > 0 && (
          <div className="listen">
            <div className="listen-text">
              <h3>{tx.hear}</h3>
              <p>{tx.hearNote}</p>
            </div>
            {!shared && <LanguagePick name="voice-lang" lang={lang} onChange={setLang} />}
            {shared &&
              people.map((name) => (
                <VoiceButton key={name} plans={scored} person={name} lang={lang} date={result.date} label={tx.playFor(name)} className="voice-family" />
              ))}
            <VoiceButton plans={scored} lang={lang} date={result.date} label={tx.playAll} className="voice-family" />
          </div>
        )}
        {!shared && (result.share_token || result.share_id) && <ShareBar request={request} result={result} onShared={onShared} />}
      </div>
    </main>
  );
}

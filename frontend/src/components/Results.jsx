import { useEffect, useRef, useState } from "react";
import { IS_MOCK, mailReady, mapReady } from "../api.js";
import { smogAvoided, summarise } from "../lib/summary.js";
import { summaryHi, t } from "../lib/i18n.js";
import { walkFor } from "../lib/walks.js";
import AskChat from "./AskChat.jsx";
import LanguagePick from "./LanguagePick.jsx";
import MorningEmail from "./MorningEmail.jsx";
import PlanCard from "./PlanCard.jsx";
import DataSource from "./DataSource.jsx";
import RouteFinder from "./RouteFinder.jsx";
import ShareBar from "./ShareBar.jsx";
import Timeline from "./Timeline.jsx";
import VoiceButton from "./VoiceButton.jsx";

/** Say so plainly whenever the numbers aren't the live forecast the user asked for. */
function forecastNotice(request, result, tx) {
  const day = tx.date(result.date);
  if (IS_MOCK) return `Demo data: the saved result for Meera's family in Delhi on ${day}, from a real forecast saved on 18 December 2026. Your own entries and chosen day aren't used.`;
  if (request.replay) return tx.savedDay(day);
  if (result.date !== request.date) return tx.otherDay(tx.date(request.date), day);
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
  // English by default on your own plan; Hindi is one tap away. Shared plans keep Hindi first for elders.
  const [voiceLang, setVoiceLang] = useState("en");
  const lang = shared ? ui : voiceLang;
  const setLang = shared ? setUi : setVoiceLang;
  const tx = t(ui);
  const notice = offline ? tx.offline : forecastNotice(request, result, tx);
  const scored = result.plans.filter((p) => !p.error);
  // On a shared plan, each person can play their own part straight from the top of the page.
  const people = [...new Set(scored.flatMap((p) => p.people || []))];
  const names = Object.fromEntries(request.plans.map((p) => [p.id, p.activity]));
  const byAgent = Boolean(result.agent_used) || result.plans.some((p) => p.reason_source === "agent" || p.decision_source === "agent");
  const avoided = smogAvoided(result.plans);
  const walk = shared ? null : walkFor(request, result);
  const [hasMap, setHasMap] = useState(false);
  const [hasMail, setHasMail] = useState(false);
  useEffect(() => {
    let here = true;
    if (!shared) {
      mapReady().then((ok) => here && setHasMap(ok));
      mailReady().then((ok) => here && setHasMail(ok));
    }
    return () => (here = false);
  }, [shared]);
  // Some winter days no hour is clean enough, and nothing can move. Show what the app does on a better day.
  const stuck = !shared && !offline && !IS_MOCK && !request.replay && scored.length > 0 && scored.every((p) => p.status === "indoor_swap" || p.status === "mask");

  const cards = (
    <section aria-label="Your plans" className="plans-section">
      <ul className="cards">
        {result.plans.map((p) => (
          <PlanCard key={p.id} plan={p} activity={names[p.id] || "Plan"} plans={scored} lang={lang} date={result.date} ui={ui} place={result.location?.name} />
        ))}
      </ul>
      <p className="note">
        {tx.cardsNote(byAgent, IS_MOCK || Boolean(request.replay) || Boolean(request.no_agent))}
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
          {shared && <LanguagePick name="ui-lang" lang={ui} onChange={setUi} label={tx.uiLang} className="segmented-light" />}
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
      {stuck && (
        <p className="notice">
          The smog is too thick all day for any plan to move outdoors. <a href="?demo">See a day when plans could move</a>.
        </p>
      )}
      <Timeline timeline={result.timeline} plans={result.plans} request={request} ui={ui} />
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
              <p className="avoided-head">{tx.avoidedHead(avoided.pct)}</p>
              <p className="note">
                {tx.avoidedLine(avoided)} <span className="avoided-how">{tx.avoidedHow}</span>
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
      {!shared && hasMail && scored.length > 0 && <MorningEmail request={request} plans={scored} />}
      <div className="results-body">
        {cards}
        <AskChat request={request} plans={result.plans} ui={ui} />
      </div>
      {/* Outside the grid above, so the Ask box that follows the plans stops before the map. */}
      {walk && (hasMap || (walk.indoors && !walk.must)) && <RouteFinder walk={walk} place={result.location} />}
      <DataSource location={result.location} station={result.station || null} checked replay={Boolean(request.replay)} ui={ui} />
    </main>
  );
}

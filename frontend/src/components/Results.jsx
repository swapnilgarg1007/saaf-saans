import { useEffect, useRef, useState } from "react";
import { IS_MOCK } from "../api.js";
import { cleanestStretch } from "../lib/dayCurve.js";
import { formatTime } from "../lib/time.js";
import { alsoLine, forecastNotice, headline, stationLine, t } from "../lib/i18n.js";
import AskChat from "./AskChat.jsx";
import Face from "./Face.jsx";
import LanguagePick from "./LanguagePick.jsx";
import LiveText from "./LiveText.jsx";
import MorningEmail from "./MorningEmail.jsx";
import PlanCard from "./PlanCard.jsx";
import RouteFinder from "./RouteFinder.jsx";
import ShareBar from "./ShareBar.jsx";
import Sky from "./Sky.jsx";
import Timeline from "./Timeline.jsx";
import VoiceButton from "./VoiceButton.jsx";

export default function Results({ request, result, onEdit, shared = false, expiresAt }) {
  const heading = useRef(null);
  useEffect(() => {
    heading.current.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, []);

  // The shared page usually goes to Papa or Dadi, so it opens in Hindi. One switch sets the page and the voice.
  const [ui, setUi] = useState(shared ? "hi" : "en");
  const [voiceLang, setVoiceLang] = useState("hi");
  const lang = shared ? ui : voiceLang;
  const tx = t(ui);
  const notice = forecastNotice(request, result, IS_MOCK, ui);
  const scored = result.plans.filter((p) => !p.error);
  const names = Object.fromEntries(request.plans.map((p) => [p.id, p.activity]));
  const clean = cleanestStretch(result.timeline);
  const also = alsoLine(result.plans, ui);

  return (
    <main className="results" lang={ui === "hi" ? "hi" : undefined}>
      <div className="results-head">
        <Sky bleed />
        <Face mood={scored.some((p) => p.status === "moved") ? "grin" : scored.some((p) => p.mask_advised) ? "mask" : scored.some((p) => p.status === "indoor_swap") ? "meh" : "smile"} />
        <div className="results-say">
          <h2 ref={heading} tabIndex={-1}>
            {ui === "hi" ? headline(result.plans, result.date, ui) : <LiveText>{headline(result.plans, result.date, ui)}</LiveText>}
          </h2>
          {also && <p className="results-also">{also}</p>}
          <p>
            {tx.city(result.location.name)}, {tx.date(result.date)}
          </p>
        </div>
        <div className="results-actions">
          {shared && <LanguagePick name="ui-lang" lang={ui} onChange={setUi} label={tx.uiLang} />}
          <button type="button" className="button-quiet" onClick={onEdit}>
            {shared ? tx.ownDay : tx.edit}
          </button>
        </div>
      </div>
      {shared && scored.length > 0 && (
        <div className="play-top">
          <VoiceButton plans={scored} lang={lang} date={result.date} label={tx.playTop} ui={ui} />
          <p className="note">{tx.playTopNote}</p>
        </div>
      )}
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
      {result.station && (
        <p className="notice notice-station" role="status">
          {stationLine(result.station, ui)}
        </p>
      )}
      <Timeline timeline={result.timeline} plans={result.plans} request={request} ui={ui} />
      <div className="results-body">
        <section aria-label={tx.plans} className="plans-section">
          <ul className="cards">
            {result.plans.map((p) => (
              <PlanCard key={p.id} plan={p} activity={names[p.id] || "Plan"} plans={scored} lang={lang} date={result.date} ui={ui} />
            ))}
          </ul>
          {!shared && (
            <div className="glance">
              {scored.length > 0 && (
                <div className="listen">
                  <div className="listen-text">
                    <h3>{tx.hear}</h3>
                    <p>{tx.hearNote}</p>
                  </div>
                  <LanguagePick name="voice-lang" lang={lang} onChange={setVoiceLang} />
                  <VoiceButton plans={scored} lang={lang} date={result.date} label={tx.playAll} className="voice-family" ui={ui} />
                </div>
              )}
              {result.share_id && <ShareBar result={result} />}
              <MorningEmail request={request} />
            </div>
          )}
        </section>
        <AskChat request={request} plans={result.plans} ui={ui} />
      </div>
      {!shared && <RouteFinder slow={request.people.some((p) => p.type !== "healthy_adult")} when={`Best between ${formatTime(clean.start)} and ${formatTime(clean.end)}`} />}
      {tx.disclaimer && <p className="results-disclaimer">{tx.disclaimer}</p>}
    </main>
  );
}

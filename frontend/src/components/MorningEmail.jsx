import { useState } from "react";
import { familyEmail } from "../api.js";
import { emailRequest, listNames, loadFamily, looksLikeEmail, saveFamily } from "../lib/family.js";

/** Email the whole family the day's plan every morning. Each person confirms once, from their own inbox. */
export default function MorningEmail({ request }) {
  const saved = loadFamily()?.mail || null;
  const hasMe = request.people.some((p) => p.name.toLowerCase() === "me");
  const [emails, setEmails] = useState(saved?.emails || {});
  const [myName, setMyName] = useState(saved?.myName || "");
  const [on, setOn] = useState(saved);
  const [state, setState] = useState({ busy: "", error: "", said: "" });

  const run = async (busy, work) => {
    setState({ busy, error: "", said: "" });
    try {
      setState({ busy: "", error: "", said: (await work()) || "" });
    } catch (e) {
      setState({ busy: "", error: e.message, said: "" });
    }
  };

  const submit = (e) => {
    e.preventDefault();
    const filled = Object.fromEntries(request.people.map((p) => [p.id, (emails[p.id] || "").trim()]).filter(([, v]) => v));
    const list = Object.values(filled);
    const wrong = list.find((v) => !looksLikeEmail(v));
    const error = !list.length ? "Add at least one email address." : wrong ? `"${wrong}" doesn't look like an email address.` : hasMe && !myName.trim() ? "Add your name, so the family knows which plan is yours." : "";
    if (error) return setState({ busy: "", error, said: "" });
    return run("Saving…", async () => {
      const { family_id, left_out = [] } = await familyEmail("", { request: emailRequest(request, myName), emails: list, family_id: on?.family_id });
      const kept = Object.fromEntries(Object.entries(filled).filter(([, v]) => !left_out.includes(v.toLowerCase())));
      const mail = { family_id, emails: kept, myName: myName.trim() };
      saveFamily({ mail });
      setOn(mail);
      const missed = left_out.length ? ` We couldn't add ${listNames(left_out)}. If they already get a morning plan from us, they need to unsubscribe from that one first.` : "";
      return `Almost there. Anyone new gets one email from AWS: tap Confirm in it, and the plan arrives every morning at 5:30.${missed}`;
    });
  };
  const sendNow = () =>
    run("Sending…", async () => {
      await familyEmail("/send", { family_id: on.family_id });
      return "Today's plan is on its way to everyone who has confirmed.";
    });
  const stop = () =>
    run("Stopping…", async () => {
      await familyEmail("/stop", { family_id: on.family_id });
      saveFamily({ mail: null });
      setOn(null);
      return "Stopped. Nobody will get it any more.";
    });

  return (
    <form className="morning" onSubmit={submit} noValidate aria-labelledby="morning-title">
      <div>
        <h3 id="morning-title">Email the family every morning</h3>
        <p>Everyone gets the whole family's day at 5:30 AM. Leave a box empty to skip someone.</p>
      </div>
      <ul>
        {request.people.map((p) => {
          const me = p.name.toLowerCase() === "me";
          return (
            <li key={p.id}>
              {me ? (
                <input aria-label="Your name" placeholder="Your name" maxLength={30} autoComplete="given-name" value={myName} onChange={(e) => setMyName(e.target.value)} />
              ) : (
                <b>{p.name}</b>
              )}
              <input
                type="email"
                inputMode="email"
                autoComplete={me ? "email" : "off"}
                maxLength={120}
                aria-label={`Email for ${me ? "you" : p.name}`}
                placeholder="name@example.com"
                value={emails[p.id] || ""}
                onChange={(e) => setEmails((m) => ({ ...m, [p.id]: e.target.value }))}
              />
            </li>
          );
        })}
      </ul>
      <div className="morning-actions">
        <button type="submit" className="button-main" disabled={Boolean(state.busy)}>
          {state.busy || (on ? "Save changes" : "Start the morning email")}
        </button>
        {on && (
          <>
            <button type="button" className="button-quiet" onClick={sendNow} disabled={Boolean(state.busy)}>Send today's now</button>
            <button type="button" className="button-link" onClick={stop} disabled={Boolean(state.busy)}>Stop it</button>
          </>
        )}
      </div>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <p className="note" role="status">{state.said || "The email doesn't mention health conditions. We delete the addresses when you stop, or after 60 days."}</p>
    </form>
  );
}

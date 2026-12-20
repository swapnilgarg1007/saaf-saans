import { useEffect, useState } from "react";
import { familyEmail, IS_MOCK } from "../api.js";
import { isMe, keyOf, listNames, loadMorning, looksLikeEmail, morningRequest, planMark, saveMorning } from "../lib/family.js";
import { formatTime } from "../lib/time.js";
import { ChevronIcon } from "./icons.jsx";

const STATE = { on: "Confirmed", waiting: "Waiting for them to confirm", off: "Not getting it" };

/** The same lines the email has (backend/src/family.py), from the plan on this page. */
function Sample({ plans, names, rename }) {
  return (
    <div className="morning-sample">
      <p className="morning-sample-from">
        <b>Saaf Saans</b> <span>5:30 AM</span>
      </p>
      <p className="morning-sample-title">Your family's day</p>
      <ul>
        {plans.map((p) => (
          <li key={p.id}>
            <b>
              {names[p.id] || "Plan"} ({listNames(p.people.map(rename))})
            </b>
            {p.status === "indoor_swap" ? (
              <span>Indoors today. The cleanest time outside is still about {Math.round(p.avg_pm2_5)}.</span>
            ) : (
              <span>
                {formatTime(p.suggested_start)} to {formatTime(p.suggested_end)}
                {p.original_start && p.original_start !== p.suggested_start ? `, usually ${formatTime(p.original_start)}` : ""}. PM2.5 about {Math.round(p.avg_pm2_5)}.
                {p.mask_advised ? " Wear an N95." : ""}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One row on the results page that opens into: who gets it, what it looks like, and who has confirmed. */
export default function MorningEmail({ request, plans }) {
  const [on, setOn] = useState(loadMorning);
  const [open, setOpen] = useState(false);
  const [emails, setEmails] = useState(on?.emails || {});
  const [myName, setMyName] = useState(on?.myName || "");
  const [who, setWho] = useState({}); // email -> "on" | "waiting" | "off"
  const [state, setState] = useState({ busy: "", error: "", said: "" });
  const rename = (name) => (isMe(name) ? myName.trim() || "you" : name);
  const id = on?.family_id;

  // Coming back from the inbox after tapping Confirm, the list should already say so.
  useEffect(() => {
    if (!id) return undefined;
    let here = true;
    const look = () =>
      familyEmail("/status", { family_id: id, emails: Object.values(on.emails) })
        .then(({ people }) => here && setWho(Object.fromEntries(people.map((p) => [p.email, p.state]))))
        .catch(() => {}); // the list just doesn't show who has confirmed
    look();
    window.addEventListener("focus", look);
    return () => {
      here = false;
      window.removeEventListener("focus", look);
    };
  }, [id, on]);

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
    const filled = Object.fromEntries(request.people.map((p) => [keyOf(p.name), (emails[keyOf(p.name)] || "").trim().toLowerCase()]).filter(([, v]) => v));
    const list = [...new Set(Object.values(filled))];
    const wrong = list.find((v) => !looksLikeEmail(v));
    const mine = request.people.some((p) => isMe(p.name));
    const error = !list.length
      ? "Add at least one email address."
      : wrong
        ? `"${wrong}" doesn't look like an email address.`
        : mine && (!myName.trim() || isMe(myName))
          ? "Add your name, so the family knows which plan is yours."
          : "";
    if (error) return setState({ busy: "", error, said: "" });
    const again = Boolean(on) && !changed && !typed;
    return run(again ? "Sending…" : "Saving…", async () => {
      const { family_id, left_out = [] } = await familyEmail("", { request: morningRequest(request, myName), emails: list, family_id: id });
      const kept = Object.fromEntries(Object.entries(filled).filter(([, v]) => !left_out.includes(v)));
      const next = { family_id, emails: kept, myName: myName.trim(), plan: planMark(request) };
      saveMorning(next);
      setOn(next);
      return left_out.length ? `Couldn't add ${listNames(left_out)}. If they already get a morning plan from us, they need to unsubscribe from that one first.` : again ? "Sent again. Tap Confirm subscription in it." : "";
    });
  };
  const sendNow = () =>
    run("Sending…", async () => {
      await familyEmail("/send", { family_id: id });
      return "Today's plan is on its way to everyone who has confirmed.";
    });
  const stop = () =>
    run("Stopping…", async () => {
      await familyEmail("/stop", { family_id: id });
      saveMorning(null);
      setOn(null);
      setWho({});
      return "Stopped. Nobody will get it any more.";
    });

  const getting = request.people.filter((p) => on?.emails[keyOf(p.name)]);
  const waiting = getting.filter((p) => who[on.emails[keyOf(p.name)]] === "waiting");
  const confirmed = getting.some((p) => who[on.emails[keyOf(p.name)]] === "on");
  const changed = on && on.plan !== planMark(request);
  const typed = on && request.people.some((p) => (emails[keyOf(p.name)] || "").trim().toLowerCase() !== (on.emails[keyOf(p.name)] || ""));
  const line = !on
    ? "Everyone's new times, in their inbox at 5:30 AM, from that day's air."
    : waiting.length
      ? `Waiting for ${listNames(waiting.map((p) => rename(p.name)))} to tap Confirm in the email we sent.`
      : `On for ${listNames(getting.map((p) => rename(p.name))) || "your family"}, every day at 5:30 AM.`;

  return (
    <section className={`morning ${open ? "is-open" : ""}`} aria-labelledby="morning-title">
      <div className="morning-head">
        <div>
          <h3 id="morning-title">Email this to the family every morning</h3>
          <p>{line}</p>
        </div>
        <button type="button" className="button-quiet" aria-expanded={open} aria-controls="morning-body" onClick={() => setOpen(!open)}>
          {open ? "Close" : on ? "Manage" : "Set it up"} <ChevronIcon />
        </button>
      </div>
      {open && (
        <form id="morning-body" className="morning-body" onSubmit={submit} noValidate>
          <div className="morning-who">
            <h4>Who should get it?</h4>
            <ul>
              {request.people.map((p) => {
                const key = keyOf(p.name);
                const me = isMe(p.name);
                const now = on?.emails[key] && on.emails[key] === (emails[key] || "").trim().toLowerCase() ? who[on.emails[key]] : "";
                return (
                  <li key={p.id}>
                    {me ? (
                      <input aria-label="Your name" placeholder="Your name" maxLength={30} autoComplete="given-name" value={myName} onChange={(e) => setMyName(e.target.value)} />
                    ) : (
                      <label htmlFor={`mail-${p.id}`}>{p.name}</label>
                    )}
                    <input
                      id={`mail-${p.id}`}
                      type="email"
                      inputMode="email"
                      autoComplete={me ? "email" : "off"}
                      maxLength={120}
                      aria-label={me ? "Your email" : undefined}
                      placeholder={me ? "you@example.com" : "Email, or leave empty"}
                      value={emails[key] || ""}
                      onChange={(e) => {
                        setEmails((m) => ({ ...m, [key]: e.target.value }));
                        setState({ busy: "", error: "", said: "" });
                      }}
                    />
                    {now && <span className={`morning-state is-${now}`}>{STATE[now]}</span>}
                  </li>
                );
              })}
            </ul>
            {state.error && <p className="error" role="alert">{state.error}</p>}
            {changed && !state.error && <p className="note">Your plans have changed since you set this up. Tap Update so the email uses these.</p>}
            <div className="morning-actions">
              {(!on || changed || typed) && (
                <button type="submit" className="button-main" disabled={Boolean(state.busy)}>
                  {state.busy || (on ? "Update" : "Start the morning email")}
                </button>
              )}
              {on && !changed && !typed && confirmed && (
                <button type="button" className="button-main" onClick={sendNow} disabled={Boolean(state.busy)}>
                  {state.busy || "Send today's now"}
                </button>
              )}
              {on && !changed && !typed && waiting.length > 0 && (
                <button type="submit" className="button-quiet" disabled={Boolean(state.busy)}>
                  {state.busy || "Send the confirm email again"}
                </button>
              )}
              {on && (
                <button type="button" className="button-link" onClick={stop} disabled={Boolean(state.busy)}>
                  Stop it
                </button>
              )}
            </div>
            <p className="note" role="status">
              {state.said ||
                (waiting.length
                  ? "They each got one email from AWS. Tap Confirm subscription in it, once. Check spam if it isn't there."
                  : on
                    ? "Every email has an unsubscribe link."
                    : "Each person confirms once from their own inbox. Addresses are deleted when you stop it, or after 60 days.")}
              {IS_MOCK && " This is the demo, so no email is sent."}
            </p>
          </div>
          <div>
            <h4>What they'll see</h4>
            <Sample plans={plans} names={Object.fromEntries(request.plans.map((p) => [p.id, p.activity]))} rename={rename} />
          </div>
        </form>
      )}
    </section>
  );
}

import { useState } from "react";
import { summarise } from "../lib/summary.js";
import { formatDate } from "../lib/time.js";

/** Send the plan to the family: the phone's share sheet, WhatsApp, or a copied link. */
export default function ShareBar({ result }) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}${window.location.pathname}?plan=${result.share_id}`;
  const text = `Saaf Saans plan for ${formatDate(result.date)}: ${summarise(result.plans)}. Open it to see the new times and hear them in Hindi:`;
  const canNativeShare = typeof navigator.share === "function";

  const nativeShare = async () => {
    try {
      await navigator.share({ title: "Saaf Saans plan", text, url });
    } catch {
      // The person closed the share sheet; nothing to do.
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("Copy this link:", url);
    }
  };

  return (
    <div className="share">
      <div className="share-text">
        <h3>Send it to the family</h3>
        <p>Anyone with the link can see this plan and play it aloud for 7 days.</p>
      </div>
      <div className="share-actions">
        {canNativeShare ? (
          <button type="button" className="button-main" onClick={nativeShare}>
            Share
          </button>
        ) : (
          <a className="button-main" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener noreferrer">
            Send on WhatsApp
          </a>
        )}
        <button type="button" className="button-quiet" onClick={copy}>
          {copied ? "Link copied" : "Copy link"}
        </button>
      </div>
      <p className="sr-only" role="status">
        {copied ? "Link copied" : ""}
      </p>
    </div>
  );
}

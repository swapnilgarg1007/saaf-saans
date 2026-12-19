import { useState } from "react";
import { sharePlan } from "../api.js";
import { summarise } from "../lib/summary.js";
import { formatDate } from "../lib/time.js";

/** Send the plan to the family. Nothing is stored until the person asks for a link here. */
export default function ShareBar({ request, result, onShared }) {
  const [shareId, setShareId] = useState(result.share_id || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const url = shareId ? `${window.location.origin}${window.location.pathname}?plan=${shareId}` : "";
  const text = `Saaf Saans plan for ${formatDate(result.date)}: ${summarise(result.plans)}. Open it to see the new times and hear them in Hindi:`;
  const canNativeShare = typeof navigator.share === "function";

  const makeLink = async () => {
    setBusy(true);
    setError("");
    try {
      const id = await sharePlan(request, result);
      setShareId(id);
      onShared?.(id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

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
        <p>
          {shareId
            ? "Anyone with the link can see this plan, with names and health types, and play it aloud for 7 days."
            : "Making a link saves this plan, with names and health types, for 7 days. Nothing is saved until you ask."}
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="share-actions">
        {!shareId ? (
          <button type="button" className="button-main" onClick={makeLink} disabled={busy}>
            {busy ? "Making the link…" : "Make a share link"}
          </button>
        ) : canNativeShare ? (
          <button type="button" className="button-main" onClick={nativeShare}>
            Share
          </button>
        ) : (
          <a className="button-main" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener noreferrer">
            Send on WhatsApp
          </a>
        )}
        {shareId && (
          <button type="button" className="button-quiet" onClick={copy}>
            {copied ? "Link copied" : "Copy link"}
          </button>
        )}
      </div>
      <p className="sr-only" role="status">
        {copied ? "Link copied" : shareId ? "Share link ready" : ""}
      </p>
    </div>
  );
}

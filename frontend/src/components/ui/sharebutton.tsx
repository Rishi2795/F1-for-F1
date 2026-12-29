import { useState } from "react";
import { Share2 } from "lucide-react";
import { reportError } from "../../lib/report";
import { share, type ShareCard } from "../../lib/sharecard";
import { chip } from "./chipstyle";

const DONE = { shared: "Shared", saved: "Picture saved", cancelled: "Share" } as const;

/** Turns a result into a picture to post. `label` says what is being shared, for screen readers. */
export function ShareButton({ card, label }: { card: () => ShareCard; label: string }) {
  const [text, setText] = useState("Share");
  const go = () => {
    share(card(), window.location.href)
      .then((outcome) => setText(DONE[outcome]))
      .catch((error) => {
        reportError("share", error);
        setText("Could not share");
      });
  };
  return (
    <button type="button" onClick={go} aria-label={`Share ${label}`} className={chip(false)}>
      <Share2 aria-hidden="true" size={13} /> <span aria-live="polite">{text}</span>
    </button>
  );
}

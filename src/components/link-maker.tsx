"use client";

import { startTransition, useActionState, useState } from "react";
import type { LinkState } from "@/app/actions";

/** Makes a one-time link. It is shown once, because only a hash of it is stored. */
export function LinkMaker(props: { action: () => Promise<LinkState>; button: string; message: string; note: string }) {
  const [state, make, pending] = useActionState(props.action, null);
  const [copied, setCopied] = useState<"" | "done" | "failed">("");
  const url = state && "url" in state ? state.url : null;

  if (!url) {
    return (
      <>
        <button className="button-second mt-4" disabled={pending} onClick={() => startTransition(() => make())}>
          {pending ? "Making link…" : props.button}
        </button>
        <p role="alert" className="mt-2 text-alert empty:hidden">{state && "error" in state ? state.error : null}</p>
      </>
    );
  }
  return (
    <div className="mt-4">
      <label className="block font-medium">
        Private link
        <input className="field text-sm" readOnly value={url} onFocus={(event) => event.target.select()} />
      </label>
      <p className="mt-2 text-sm text-muted">{props.note}</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <button
          className="button-second"
          onClick={() => navigator.clipboard.writeText(url).then(() => setCopied("done"), () => setCopied("failed"))}
        >
          <span aria-live="polite">{copied === "done" ? "Copied" : "Copy link"}</span>
        </button>
        <a className="button-second" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`${props.message} ${url}`)}`}>
          Open WhatsApp
        </a>
      </div>
      <p role="alert" className="mt-2 text-alert empty:hidden">{copied === "failed" ? "The link could not be copied. Press and hold it above, then choose Copy." : null}</p>
    </div>
  );
}

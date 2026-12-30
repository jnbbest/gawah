"use client";

import { startTransition, useActionState, type ReactNode } from "react";
import type { FormState } from "@/app/actions";

export type FormAction = (state: FormState, form: FormData) => Promise<FormState>;

/** A form that shows problems next to its button and keeps what was typed when something is wrong. */
export function ActionForm(props: {
  action: FormAction;
  button: string;
  busy?: string;
  look?: "main" | "second" | "link";
  className?: string;
  /** Gets the answers so far and the name of the box that was just edited. */
  onEdit?: (form: FormData, edited: string) => void;
  children?: ReactNode;
}) {
  const [state, submit, pending] = useActionState(props.action, null);
  const look = { main: "button", second: "button-second", link: "text-link" }[props.look ?? "main"];
  return (
    <form
      action={submit}
      onSubmit={(event) => {
        // React empties a form after its action runs. Sending it by hand keeps the answers.
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(() => submit(form));
      }}
      onChange={(event) => {
        const form = event.currentTarget;
        const { name } = event.target as unknown as HTMLInputElement;
        // "Go ahead anyway" counts only for the answers it was ticked for.
        const sure = form.elements.namedItem("sure");
        if (name !== "sure" && sure instanceof HTMLInputElement) sure.checked = false;
        props.onEdit?.(new FormData(form), name);
      }}
      // A box that needs an answer may be inside a closed section, where the browser cannot point to it.
      onInvalidCapture={(event) => (event.target as HTMLElement).closest("details")?.setAttribute("open", "")}
      className={props.className ?? "mt-6 space-y-5"}
    >
      {props.children}
      <p role="alert" className="text-alert empty:hidden">{state?.error}</p>
      {state?.ask && (
        <label className="flex gap-3">
          <input type="checkbox" name="sure" className="mt-1 size-4 shrink-0 accent-leaf" />
          <span>{state.ask}</span>
        </label>
      )}
      <button className={look} disabled={pending}>{pending ? (props.busy ?? "Saving…") : props.button}</button>
    </form>
  );
}

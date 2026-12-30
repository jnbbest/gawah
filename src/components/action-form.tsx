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
      onChange={props.onEdit && ((event) => props.onEdit?.(new FormData(event.currentTarget), (event.target as unknown as HTMLInputElement).name))}
      className={props.className ?? "mt-6 space-y-5"}
    >
      {props.children}
      <p role="alert" className="text-alert empty:hidden">{state?.error}</p>
      <button className={look} disabled={pending}>{pending ? (props.busy ?? "Saving…") : props.button}</button>
    </form>
  );
}

"use client";

import { useActionState, type ReactNode } from "react";
import type { FormState } from "@/app/actions";

export function AccountForm(props: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  button: string;
  busy: string;
  children: ReactNode;
}) {
  const [state, submit, pending] = useActionState(props.action, null);
  return (
    <form action={submit} className="mt-8 space-y-5">
      {props.children}
      <p role="alert" className="text-alert empty:hidden">{state?.error}</p>
      <button className="button" disabled={pending}>{pending ? props.busy : props.button}</button>
    </form>
  );
}

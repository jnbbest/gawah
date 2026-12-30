import type { Metadata } from "next";
import Link from "next/link";
import { resetAction } from "@/app/actions";
import { NewPasswordField } from "@/components/account-fields";
import { ActionForm } from "@/components/action-form";
import { getDb } from "@/db/client";
import { peekLink } from "@/lib/links";

export const metadata: Metadata = { title: "Set a new password" };

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await peekLink(await getDb(), "reset", token);
  if (!link) {
    return (
      <>
        <h1>This link no longer works</h1>
        <p className="mt-2 text-muted">It has expired, been replaced or already been used. Ask the other person for a new one, or <Link className="text-link" href="/sign-in">sign in</Link>.</p>
      </>
    );
  }
  return (
    <>
      <h1>Set a new password</h1>
      <p className="mt-2 text-muted">For the {link.role}. {link.madeBy} made this link. Using it signs you out on your other devices and is written in the history.</p>
      <ActionForm action={resetAction.bind(null, token)} button="Save new password">
        <NewPasswordField />
      </ActionForm>
    </>
  );
}

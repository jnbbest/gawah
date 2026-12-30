import type { Metadata } from "next";
import Link from "next/link";
import { NameField, NewPasswordField, SetupCodeField } from "@/components/account-fields";
import { ActionForm } from "@/components/action-form";
import { WakeDatabase } from "@/components/wake-database";
import { setupAction } from "@/app/actions";

export const metadata: Metadata = { title: "Set up" };

export default function SetupPage() {
  return (
    <>
      <WakeDatabase />
      <h1>Set up your copy</h1>
      <p className="mt-2 text-muted">This creates the lender account. It can only be done once. The borrower joins later with a link you send.</p>
      <ActionForm action={setupAction} button="Create lender account" busy="Creating account…">
        <SetupCodeField />
        <NameField />
        <NewPasswordField />
      </ActionForm>
      <p className="mt-6 text-muted">Already set up? <Link className="text-link" href="/sign-in">Sign in</Link></p>
    </>
  );
}

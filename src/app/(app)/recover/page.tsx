import type { Metadata } from "next";
import { NewPasswordField, SetupCodeField } from "@/components/account-fields";
import { ActionForm } from "@/components/action-form";
import { WakeDatabase } from "@/components/wake-database";
import { recoverAction } from "@/app/actions";

export const metadata: Metadata = { title: "Recover the lender account" };

export default function RecoverPage() {
  return (
    <>
      <WakeDatabase />
      <h1>Recover the lender account</h1>
      <p className="mt-2 text-muted">This signs the lender out everywhere and sets a new password. Both people will see it in the history.</p>
      <ActionForm action={recoverAction} button="Set new password">
        <SetupCodeField />
        <NewPasswordField />
      </ActionForm>
    </>
  );
}

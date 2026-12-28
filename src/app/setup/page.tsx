import Link from "next/link";
import { AccountForm } from "@/components/account-form";
import { WakeDatabase } from "@/components/wake-database";
import { setupAction } from "../actions";

export default function SetupPage() {
  return (
    <>
      <WakeDatabase />
      <h1 className="text-3xl font-semibold">Set up your copy</h1>
      <p className="mt-2 text-muted">This creates the lender account. It can only be done once.</p>
      <AccountForm action={setupAction} button="Create lender account" busy="Creating account…">
        <label className="block font-medium">
          Setup code
          <input className="field" name="setupCode" type="password" autoComplete="off" required />
          <span className="mt-1 block text-sm font-normal text-muted">The private SETUP_CODE you chose when installing Gawah.</span>
        </label>
        <label className="block font-medium">
          Your name
          <input className="field" name="name" autoComplete="name" required maxLength={80} />
        </label>
        <label className="block font-medium">
          New password
          <input className="field" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} />
          <span className="mt-1 block text-sm font-normal text-muted">At least 10 characters.</span>
        </label>
      </AccountForm>
      <p className="mt-6 text-muted">Already set up? <Link className="font-medium text-leaf underline" href="/sign-in">Sign in</Link></p>
    </>
  );
}

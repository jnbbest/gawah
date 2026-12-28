import { AccountForm } from "@/components/account-form";
import { WakeDatabase } from "@/components/wake-database";
import { signInAction } from "../actions";

export default function SignInPage() {
  return (
    <>
      <WakeDatabase />
      <h1 className="text-3xl font-semibold">Welcome back</h1>
      <p className="mt-2 text-muted">Sign in as the lender to see your loan record.</p>
      <AccountForm action={signInAction} button="Sign in" busy="Signing in…">
        <input type="hidden" name="username" value="lender" autoComplete="username" />
        <label className="block font-medium">
          Password
          <input className="field" name="password" type="password" autoComplete="current-password" required maxLength={200} />
        </label>
      </AccountForm>
    </>
  );
}

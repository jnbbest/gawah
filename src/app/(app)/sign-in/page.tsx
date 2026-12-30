import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { WakeDatabase } from "@/components/wake-database";
import { signInAction } from "@/app/actions";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <>
      <WakeDatabase />
      <h1>Welcome back</h1>
      <p className="mt-2 text-muted">Sign in to see your loan record.</p>
      <ActionForm action={signInAction} button="Sign in" busy="Signing in…">
        <fieldset>
          <legend className="font-medium">I am the</legend>
          <div className="mt-1 grid grid-cols-2 gap-3">
            {(["lender", "borrower"] as const).map((role) => (
              <label key={role} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-white px-3 py-3 has-checked:border-leaf has-checked:bg-leaf-soft">
                <input className="size-4 accent-leaf" type="radio" name="role" value={role} defaultChecked={role === "lender"} />
                {role === "lender" ? "Lender" : "Borrower"}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block font-medium">
          Password
          <input className="field" name="password" type="password" autoComplete="current-password" required maxLength={200} />
        </label>
      </ActionForm>
      <details className="mt-8 text-muted">
        <summary className="text-link">Forgot your password?</summary>
        <p className="mt-2">Ask the other person to sign in and make a password reset link for you. It appears in the history.</p>
        <p className="mt-2">If you are the lender and they cannot help, <Link className="text-link" href="/recover">use your setup code</Link>.</p>
      </details>
      <p className="mt-8 border-t border-line pt-5 text-muted">
        New here? <Link className="text-link" href="/demo">Try the demo</Link> or <Link className="text-link" href="/welcome">read what Gawah does</Link>.
      </p>
    </>
  );
}

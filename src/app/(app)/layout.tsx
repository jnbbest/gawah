import Link from "next/link";
import type { ReactNode } from "react";

/** The narrow column used by every page except the website at /welcome. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-5 py-8">
      <header className="mb-8 text-lg font-semibold text-leaf">
        Gawah <span lang="hi" className="ml-1 font-normal text-muted">गवाह</span>
      </header>
      <main className="grow">{children}</main>
      <footer className="mt-14 border-t border-line pt-4 text-sm text-muted">
        A record, not legal advice. <Link className="text-link" href="/about">Rules and limits</Link>
      </footer>
    </div>
  );
}

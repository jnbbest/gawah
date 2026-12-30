import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Gawah", template: "%s · Gawah" },
  description: "A shared record of a loan between two people who trust each other.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#f7f5ef" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body>
        <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-5 py-8">
          <header className="mb-8 text-lg font-semibold text-leaf">
            Gawah <span lang="hi" className="ml-1 font-normal text-muted">गवाह</span>
          </header>
          <main className="grow">{children}</main>
          <footer className="mt-14 border-t border-line pt-4 text-sm text-muted">
            A record, not legal advice. <Link className="text-link" href="/about">Rules and limits</Link>
          </footer>
        </div>
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gawah",
  description: "A shared record of a loan between two people who trust each other.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#f7f5ef" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body>
        <main className="mx-auto min-h-dvh w-full max-w-md px-5 py-10">
          <p className="mb-10 text-lg font-semibold text-leaf">
            Gawah <span lang="hi" className="ml-1 font-normal text-muted">गवाह</span>
          </p>
          {children}
        </main>
      </body>
    </html>
  );
}

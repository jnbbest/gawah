import type { Metadata, Viewport } from "next";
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
      <body>{children}</body>
    </html>
  );
}

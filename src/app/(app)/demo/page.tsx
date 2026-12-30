import type { Metadata } from "next";
import { Demo } from "@/components/demo";

export const metadata: Metadata = { title: "Demo", description: "Try Gawah with a made-up loan. No account is needed." };

/** Open to everyone. It must never ask who is signed in or touch the database. */
export default function DemoPage() {
  return (
    <>
      <Demo />
      <noscript><p className="notice">The demo needs JavaScript, because it runs only in your browser.</p></noscript>
    </>
  );
}

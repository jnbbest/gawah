"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Quietly wakes the sleeping database while the person types. Shows nothing. */
export function WakeDatabase() {
  const router = useRouter();
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/wake", { method: "POST", signal: stop.signal })
      .then((reply) => (reply.ok ? reply.json() : null))
      .then((reply: { needsSetup?: boolean } | null) => {
        if (reply?.needsSetup) router.replace("/setup");
      })
      .catch(() => {}); // Signing in tries again and reports any real problem.
    return () => stop.abort();
  }, [router]);
  return null;
}

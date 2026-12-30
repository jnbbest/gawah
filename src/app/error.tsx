"use client";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <>
      <h1 className="text-3xl font-semibold">Something went wrong</h1>
      <p className="mt-2 text-muted">Gawah could not reach its records. Please try again in a moment.</p>
      <button className="button mt-8" onClick={() => retry()}>Try again</button>
    </>
  );
}

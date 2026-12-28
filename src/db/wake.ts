const WAITS_MS = [250, 500, 1_000, 2_000];

// Wrong password, unknown database or no permission: trying again will not help.
const PERMANENT = new Set(["28000", "28P01", "3D000", "42501"]);

export async function wakeWithRetry(
  ping: () => Promise<unknown>,
  sleep: (ms: number) => Promise<unknown> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await ping();
      return;
    } catch (error) {
      const wait = WAITS_MS[attempt];
      const code = (error as { code?: string }).code ?? "";
      if (wait === undefined || PERMANENT.has(code)) throw error;
      await sleep(wait);
    }
  }
}

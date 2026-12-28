import { getDb } from "@/db/client";
import { needsSetup } from "@/lib/accounts";

export const dynamic = "force-dynamic";

/** Called when the sign-in page opens, so the database is awake before the password is sent. */
export async function POST() {
  try {
    return Response.json({ needsSetup: await needsSetup(await getDb()) });
  } catch (error) {
    console.error("Could not wake the database:", error);
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
}

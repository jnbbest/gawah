// Runs the built app against a fresh Postgres in memory, the same way the live site runs.
import { spawn, spawnSync } from "node:child_process";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const db = new PGLiteSocketServer({ db: await PGlite.create(), port: 5498, host: "127.0.0.1", maxConnections: 10 });
await db.start();
const env = { ...process.env, DATABASE_URL: "postgres://postgres:postgres@127.0.0.1:5498/postgres?sslmode=disable", SETUP_CODE: "e2e-setup-code-0123456789" };
const run = (...args) => spawn(process.execPath, args, { env, stdio: "inherit" });
await new Promise((done, fail) => run("scripts/migrate.mjs").on("exit", (code) => (code === 0 ? done() : fail(new Error("Migration failed")))));
const app = run("node_modules/next/dist/bin/next", "start", "-p", "3123");
const stop = () => {
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(app.pid), "/T", "/F"]);
  else app.kill();
  process.exit();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

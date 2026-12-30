import { index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { Details } from "@/lib/history";

export const role = pgEnum("role", ["lender", "borrower"]);

/** One loan has exactly two people, so each role can exist only once. */
export const people = pgTable("people", {
  id: uuid("id").primaryKey().defaultRandom(),
  role: role("role").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** The newest history entry in this person's last download. */
  lastDownload: integer("last_download").notNull().default(0),
});

/** One-time links. Only a hash is stored, so the database cannot reveal a working link. */
export const links = pgTable("links", {
  tokenHash: text("token_hash").primaryKey(),
  kind: text("kind").$type<"invite" | "reset">().notNull(),
  /** The person the link is for. */
  role: role("role").notNull(),
  createdBy: uuid("created_by").notNull().references(() => people.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

/** Only a hash of the cookie is stored, so a leaked database cannot sign anyone in. */
export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  personId: uuid("person_id").notNull().references(() => people.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const attempts = pgTable(
  "attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** What was tried, such as "setup" or "sign-in:lender". */
    action: text("action").notNull(),
    /** Keyed hash of the visitor's address, never the address itself. */
    visitor: text("visitor").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull(),
  },
  (t) => [index("attempts_action_at").on(t.action, t.at)],
);

/** Append-only: a database trigger refuses changes and deletions. */
export const history = pgTable("history", {
  seq: integer("seq").primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull(),
  actorId: uuid("actor_id").references(() => people.id),
  actorName: text("actor_name").notNull(),
  action: text("action").notNull(),
  details: jsonb("details").$type<Details>().notNull(),
  previousHash: text("previous_hash").notNull(),
  hash: text("hash").notNull().unique(),
});

import { customType, index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { Plan } from "../plan";

/**
 * Postgres bytea. Sent as hex text ("\x…"), which Postgres reads as bytea,
 * and read back from either a Buffer or that hex text: the Neon HTTP driver
 * returns bytea as a string.
 */
const bytea = customType<{ data: Buffer; driverData: string | Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) => `\\x${value.toString("hex")}`,
  fromDriver: (value) =>
    Buffer.isBuffer(value) ? value : Buffer.from(String(value).replace(/^\\x/, ""), "hex"),
});

export const sites = pgTable("sites", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  photo: bytea("photo"),
  photoMime: text("photo_mime"),
  plan: jsonb("plan").$type<Plan>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const renderStatus = pgEnum("render_status", ["rendering", "ready", "failed"]);

export const renders = pgTable(
  "renders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    phaseId: text("phase_id").notNull(),
    /** sha256 of the prompt: the same prompt never renders twice. */
    promptHash: text("prompt_hash").notNull(),
    prompt: text("prompt").notNull(),
    status: renderStatus("status").notNull().default("rendering"),
    error: text("error"),
    video: bytea("video"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("renders_site_prompt").on(table.siteId, table.promptHash)],
);

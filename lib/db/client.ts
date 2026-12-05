import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

// Every query is one HTTPS request to Neon, which pools connections itself:
// right for Cloud Run scaling to zero, and we use no transactions. The same
// driver as ada-twin's production API.
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set (put it in .env.local)");

export const db = drizzle({ client: neon(url), schema });

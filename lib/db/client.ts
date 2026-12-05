import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

// Every query is one HTTPS request to Neon, which pools connections itself:
// right for Cloud Run scaling to zero, and we use no transactions. The same
// driver as ada-twin's production API.
// Missing only while the image is built: then nothing queries, and a query
// would fail on the placeholder host. Anywhere else it is a mistake to report.
const url = process.env.DATABASE_URL;
if (!url && process.env.NEXT_PHASE !== "phase-production-build") {
  console.error("DATABASE_URL is not set (put it in .env.local, or the service's secrets)");
}

export const db = drizzle({ client: neon(url || "postgresql://unset:unset@unset.invalid/unset"), schema });

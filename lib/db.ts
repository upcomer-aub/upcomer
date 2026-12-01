import { PrismaClient } from "@prisma/client";
import { metricsEnabled } from "@/lib/metrics/config";
import { recordQuery } from "@/lib/metrics/queries";

function createClient(): PrismaClient {
  if (!metricsEnabled()) return new PrismaClient();
  const client = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
  // Only the duration and the statement's shape are read; the values are never touched.
  client.$on("query", event => recordQuery(event.query, event.duration));
  return client as unknown as PrismaClient;
}

// One client per process, in production too: instrumentation.ts is bundled apart from the routes and would otherwise open
// a second connection pool.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
export const db = (globalForPrisma.prisma ??= createClient());

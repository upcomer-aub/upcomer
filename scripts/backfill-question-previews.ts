// Fills the screenshot regions (sourceRegions) of published exam questions that have none, by reading each exam PDF's
// layout again. Dry run by default: it only counts. Pass --apply to write, and --course=<id> for one course.
//   npm run backfill:previews                      (dry run, every course)
//   npm run backfill:previews -- --apply           (write)
//   npm run backfill:previews -- --course=course-eece350
//   npm run backfill:previews -- --refresh        (also recompute regions set automatically; dry run unless --apply)
// Only the sourceRegions column is written (by default only where it is empty); text, IDs, groups, progress and updatedAt
// never change, and a second run changes nothing. It logs counts only, never question text. Check DATABASE_URL before
// --apply.
import { db } from "@/lib/db";
import { configureLogger } from "@/lib/logger";
import { fillMissingSourceRegions } from "@/lib/question-preview-backfill";

export function parseArgs(argv: string[]) {
  const course = argv.find(arg => arg.startsWith("--course="))?.slice("--course=".length).trim();
  return { apply: argv.includes("--apply"), ...(argv.includes("--refresh") && { refresh: true }), ...(course && { courseId: course }) };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  // A dry run writes nothing at all, not even its log line to the database's log store.
  if (!options.apply) configureLogger({ persist: false });
  const database = (() => { try { return new URL(process.env.DATABASE_URL ?? "").hostname; } catch { return "unknown"; } })();
  console.log(`${options.apply ? "APPLY" : "DRY RUN"}${options.refresh ? " (refresh)" : ""} on database host ${database}${options.courseId ? `, course ${options.courseId}` : ", every course"}`);
  const counts = await fillMissingSourceRegions(options);
  console.log(JSON.stringify(counts, null, 2));
  if (!options.apply) console.log("Nothing was written. Run with --apply to write.");
}

if (process.argv[1] && /backfill-question-previews/.test(process.argv[1])) {
  main().catch(error => {
    console.error(`Backfill failed: ${error instanceof Error ? error.name : "Unknown"}`);
    process.exitCode = 1;
  }).finally(() => db.$disconnect());
}

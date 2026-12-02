// Sets the exam type of older exam papers that have none (or Quiz or Other, no longer offered), from their file name and
// the text of their first two pages. Dry run by default: it only counts. Pass --apply to write, and --course=<id> for one
// course.
//   npm run backfill:exam-types                         (dry run, every course)
//   npm run backfill:exam-types -- --apply              (write)
//   npm run backfill:exam-types -- --course=course-eece350
// Only examType is written, and only where nothing set it meanwhile. Papers nothing is detected for are listed (ID and
// course code) for an admin to fix under Admin -> Files, "Exam type missing". Check DATABASE_URL before --apply: a site
// still running older code can't read Exam 1 or Exam 2.
import { db } from "@/lib/db";
import { fillMissingExamTypes } from "@/lib/exam-type-backfill";
import { configureLogger } from "@/lib/logger";

export function parseArgs(argv: string[]) {
  const course = argv.find(arg => arg.startsWith("--course="))?.slice("--course=".length).trim();
  return { apply: argv.includes("--apply"), ...(course && { courseId: course }) };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  // A dry run writes nothing at all, not even its log line to the database's log store.
  if (!options.apply) configureLogger({ persist: false });
  const database = (() => { try { return new URL(process.env.DATABASE_URL ?? "").hostname; } catch { return "unknown"; } })();
  console.log(`${options.apply ? "APPLY" : "DRY RUN"} on database host ${database}${options.courseId ? `, course ${options.courseId}` : ", every course"}`);
  const { counts, unknown } = await fillMissingExamTypes(options);
  console.log(JSON.stringify(counts, null, 2));
  if (unknown.length) {
    console.log(`Still unknown (${unknown.length}): set these under Admin -> Files, "Exam type missing".`);
    for (const file of unknown) console.log(`  ${file.courseCode}  ${file.id}`);
  }
  if (!options.apply) console.log("Nothing was written. Run with --apply to write.");
}

if (process.argv[1] && /backfill-exam-types/.test(process.argv[1])) {
  main().catch(error => {
    console.error(`Backfill failed: ${error instanceof Error ? error.name : "Unknown"}`);
    process.exitCode = 1;
  }).finally(() => db.$disconnect());
}

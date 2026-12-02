// Helpers for `npm run db:seed-demo`: its options, which database it targets, and which tables a wipe empties.
// Nothing here opens a database connection, so the script can settle its target before the app's db module loads.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { Prisma } from "@prisma/client";

export type SeedDemoArgs = { envFile?: string; reset: boolean; wipeKeepAdmins: boolean; catalogOnly: boolean; adviceCmps271: boolean; yes: boolean };

export function parseArgs(argv: string[]): SeedDemoArgs {
  const args: SeedDemoArgs = { reset: false, wipeKeepAdmins: false, catalogOnly: false, adviceCmps271: false, yes: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--env-file" || arg.startsWith("--env-file=")) {
      const value = arg === "--env-file" ? argv[++index] : arg.slice("--env-file=".length);
      if (!value || value.startsWith("--")) throw new Error("--env-file needs a file path, for example --env-file .env.railway.");
      args.envFile = value;
    } else if (arg === "--reset") args.reset = true;
    else if (arg === "--wipe-keep-admins") args.wipeKeepAdmins = true;
    else if (arg === "--catalog-only") args.catalogOnly = true;
    else if (arg === "--advice-cmps271") args.adviceCmps271 = true;
    else if (arg === "--yes") args.yes = true;
    else throw new Error(`Unknown option ${arg}. Options: --env-file <path>, --reset, --wipe-keep-admins, --catalog-only, --advice-cmps271, --yes.`);
  }
  if (args.reset && (args.wipeKeepAdmins || args.catalogOnly || args.adviceCmps271)) throw new Error("--reset can't be combined with --wipe-keep-admins, --catalog-only, or --advice-cmps271.");
  if (args.adviceCmps271 && args.wipeKeepAdmins) throw new Error("--advice-cmps271 can't be combined with --wipe-keep-admins.");
  if (args.yes && !args.wipeKeepAdmins && !args.catalogOnly && !args.adviceCmps271) throw new Error("--yes only applies to --wipe-keep-admins, --catalog-only, and --advice-cmps271.");
  return args;
}

// With --env-file, DATABASE_URL comes from that file only (it replaces any value already set) and .env is not read.
// Without it, .env is loaded as before.
export function loadTargetEnv(args: Pick<SeedDemoArgs, "envFile">, env: Record<string, string | undefined> = process.env) {
  if (!args.envFile) {
    try {
      process.loadEnvFile?.(".env");
    } catch {
      // No .env file; rely on the environment.
    }
    return;
  }
  if (!existsSync(args.envFile)) throw new Error(`--env-file ${args.envFile} does not exist.`);
  const url = parseEnv(readFileSync(args.envFile, "utf8")).DATABASE_URL?.trim();
  if (!url) throw new Error(`--env-file ${args.envFile} has no DATABASE_URL.`);
  env.DATABASE_URL = url;
}

// Only the host and port of a database URL: the one form in which it is ever printed.
export function dbHost(url: string | undefined) {
  if (!url) return "(no DATABASE_URL)";
  try {
    const { hostname, port } = new URL(url);
    return port ? `${hostname}:${port}` : hostname;
  } catch {
    return "(unreadable DATABASE_URL)";
  }
}

// Every table a wipe empties, as Prisma delegate names, children before parents (Course must go before Faculty,
// whose link has no delete action; the rest would cascade anyway). User, Session and PasswordResetToken lose only
// the rows of non-admins. _prisma_migrations is not a model and is never touched.
export const WIPE_ORDER = [
  "mockAiExplanation", "mockExamQuestion", "mockExam", "learningEvent", "generatedPracticeQuestion", "answerKey",
  "questionWalkthrough", "questionProgress", "adviceComment", "adviceVote", "adviceReport", "advice", "questionReport",
  "questionCorrection", "question", "questionGroup", "fileProcessingRun", "courseFile", "learningTopic", "coveredTopic",
  "userCourse", "courseProfessor", "course", "professor", "term", "faculty", "logEntry",
] as const;
export const KEEP_FILTERED = ["user", "session", "passwordResetToken"] as const;
export type WipeModel = (typeof WIPE_ORDER)[number];

const delegate = (model: string) => model[0].toLowerCase() + model.slice(1);
// Models the wipe would not know about (a table added later): the wipe refuses to run while there are any.
export function uncoveredModels(models: string[] = Object.values(Prisma.ModelName)) {
  const known = new Set<string>([...WIPE_ORDER, ...KEEP_FILTERED]);
  return models.map(delegate).filter(model => !known.has(model));
}

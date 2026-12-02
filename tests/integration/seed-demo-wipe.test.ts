import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dbHost, WIPE_ORDER } from "@/prisma/demo/reset-tools";

// `npm run db:seed-demo` with --wipe-keep-admins and --catalog-only, run for real against a throwaway database: the
// TEST_DATABASE_URL in .env.test (a Neon branch made for this). It wipes that whole database, so it never runs against
// the .env or .env.railway database, and is skipped when .env.test is missing.
const readEnv = (file: string) => (existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {});
const testUrl = readEnv(".env.test").TEST_DATABASE_URL?.trim();
const testHost = dbHost(testUrl);
const otherHosts = [readEnv(".env").DATABASE_URL, readEnv(".env.railway").DATABASE_URL].filter(Boolean).map(url => dbHost(url));
if (testUrl && otherHosts.includes(testHost)) throw new Error("TEST_DATABASE_URL points at the .env or .env.railway database; refusing to wipe it.");

const stamp = `sdw-${Date.now().toString(36)}`;
const adminEmail = `${stamp}-admin@wipe-test.local`;
const adminPassword = "wipe-test-password";
let db: PrismaClient;
let dir: string;
let envFile: string;

// The script in a child process whose own DATABASE_URL is unusable, so only --env-file can lead it to the test database.
function seedDemo(...flags: string[]) {
  const result = spawnSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "prisma/seed-demo.ts", "--env-file", envFile, ...flags], {
    env: { ...process.env, DATABASE_URL: "postgresql://nobody:nothing@bogus.invalid:5432/none" }, encoding: "utf8", timeout: 280_000,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}
type Table = { count: () => Promise<number> };
async function tableCounts() {
  const counts: Record<string, number> = { user: await db.user.count(), session: await db.session.count() };
  for (const model of WIPE_ORDER) counts[model] = await (db as unknown as Record<string, Table>)[model].count();
  return counts;
}
async function catalogState() {
  const latest = async (model: "course" | "professor" | "faculty" | "term") =>
    (await (db[model] as unknown as { aggregate: (args: object) => Promise<{ _max: { updatedAt: Date | null } }> }).aggregate({ _max: { updatedAt: true } }))._max.updatedAt?.getTime();
  return {
    counts: await tableCounts(),
    updated: { course: await latest("course"), professor: await latest("professor"), faculty: await latest("faculty"), term: await latest("term") },
  };
}

describe.skipIf(!testUrl)("seed-demo wipe and catalog on the test database", () => {
  beforeAll(async () => {
    db = new PrismaClient({ datasourceUrl: testUrl });
    dir = await mkdtemp(path.join(os.tmpdir(), "upcomer-wipe-test-"));
    envFile = path.join(dir, "target.env");
    await writeFile(envFile, `DATABASE_URL=${JSON.stringify(testUrl)}\n`);

    // An admin with a session, and app data of every kind the wipe must remove.
    const admin = await db.user.create({ data: { id: `${stamp}-admin`, email: adminEmail, name: "Wipe test admin", role: "ADMIN", passwordHash: await bcrypt.hash(adminPassword, 4) } });
    await db.session.create({ data: { userId: admin.id, tokenHash: `${stamp}-admin-token`, expiresAt: new Date(Date.now() + 86_400_000) } });
    const student = await db.user.create({ data: { id: `${stamp}-student`, email: `${stamp}-student@wipe-test.local`, name: "Wipe test student", passwordHash: "x" } });
    await db.session.create({ data: { userId: student.id, tokenHash: `${stamp}-student-token`, expiresAt: new Date(Date.now() + 86_400_000) } });
    const faculty = await db.faculty.create({ data: { id: `${stamp}-faculty`, code: stamp.toUpperCase(), name: "Wipe test faculty" } });
    const course = await db.course.create({ data: { id: `${stamp}-course`, code: `WT${Date.now().toString(36)}`.toUpperCase(), name: "Wipe test course", facultyId: faculty.id } });
    await db.userCourse.create({ data: { userId: student.id, courseId: course.id } });
    const file = await db.courseFile.create({ data: { id: `${stamp}-file`, courseId: course.id, title: "Wipe test paper", category: "EXAM", originalFileName: "paper.pdf", storageKey: `${stamp}.pdf`, mimeType: "application/pdf" } });
    await db.question.create({ data: { fileId: file.id, number: 1, text: "1. Define a test." } });
    await db.logEntry.create({ data: { level: "INFO", event: "wipe_test", context: {} } });
  }, 60_000);

  afterAll(async () => {
    try {
      await db.user.deleteMany({ where: { id: { startsWith: stamp } } });
      await db.faculty.deleteMany({ where: { id: { startsWith: stamp } } });
    } finally {
      await db.$disconnect();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("a dry run reports the test host and changes nothing", async () => {
    const before = await tableCounts();
    const { status, output } = seedDemo("--wipe-keep-admins", "--catalog-only");
    expect(status, output).toBe(0);
    expect(output).toContain(`Database: ${testHost}`);
    expect(output).toContain("DRY RUN: nothing changed.");
    expect(output).not.toContain(testUrl);
    expect(await tableCounts()).toEqual(before);
  }, 300_000);

  it("--yes keeps the admins (their login and session still work) and leaves only the catalog", async () => {
    const admins = await db.user.findMany({ where: { role: "ADMIN" }, select: { id: true, passwordHash: true }, orderBy: { id: "asc" } });
    const adminSessions = await db.session.count({ where: { user: { role: "ADMIN" } } });
    const { status, output } = seedDemo("--wipe-keep-admins", "--catalog-only", "--yes");
    expect(status, output).toBe(0);

    expect(await db.user.findMany({ where: { role: "ADMIN" }, select: { id: true, passwordHash: true }, orderBy: { id: "asc" } })).toEqual(admins);
    expect(await db.session.count()).toBe(adminSessions);
    // The same check the login form makes (authenticate in lib/auth.ts).
    const admin = await db.user.findUnique({ where: { email: adminEmail } });
    expect(await bcrypt.compare(adminPassword, admin!.passwordHash)).toBe(true);
    expect(await db.session.findUnique({ where: { tokenHash: `${stamp}-admin-token` } })).not.toBeNull();

    const counts = await tableCounts();
    expect(counts.user).toBe(admins.length);
    const catalogTables = ["course", "professor", "term", "faculty", "courseProfessor"];
    for (const model of WIPE_ORDER.filter(item => !catalogTables.includes(item))) expect(counts[model], model).toBe(0);
    expect(counts).toMatchObject({ course: 64, professor: 41, term: 3, faculty: 6, courseFile: 0, question: 0, userCourse: 0, logEntry: 0 });

    const cmps271 = await db.course.findUnique({ where: { code: "CMPS271" }, include: { professors: { include: { professor: true } }, faculty: true } });
    expect(cmps271).toMatchObject({ name: "Principles of Software Engineering", faculty: { code: "FAS" } });
    expect(cmps271!.professors.map(link => link.professor)).toEqual([expect.objectContaining({ id: "demo-prof-moustafa-nouriddine", name: "Moustafa Noureddine" })]);
    expect(await db.courseProfessor.count({ where: { professorId: "demo-prof-moustafa-nouriddine" } })).toBe(1);
  }, 300_000);

  it("running the catalog again changes nothing", async () => {
    const before = await catalogState();
    const dry = seedDemo("--catalog-only");
    expect(dry.status, dry.output).toBe(0);
    expect(dry.output).toMatch(/Will ADD:\s+faculties\s+0\s+terms\s+0\s+courses\s+0\s+professors\s+0\s+course-professor links\s+0\s/);
    expect(dry.output).toMatch(/Will SKIP \(already exist\):\s+faculties\s+6: [^\n]+\s+terms\s+3: [^\n]+\s+courses\s+64: [^\n]+\s+professors\s+41: /);
    const { status, output } = seedDemo("--catalog-only", "--yes");
    expect(status, output).toBe(0);
    expect(await catalogState()).toEqual(before);
  }, 300_000);

  it("refuses to wipe when there is no admin", async () => {
    const adminIds = (await db.user.findMany({ where: { role: "ADMIN" }, select: { id: true } })).map(user => user.id);
    await db.user.updateMany({ where: { id: { in: adminIds } }, data: { role: "STUDENT" } });
    try {
      const { status, output } = seedDemo("--wipe-keep-admins", "--yes");
      expect(status).toBe(1);
      expect(output).toContain("there is no ADMIN user");
      expect(await db.user.count()).toBe(adminIds.length);
    } finally {
      await db.user.updateMany({ where: { id: { in: adminIds } }, data: { role: "ADMIN" } });
    }
  }, 300_000);
});

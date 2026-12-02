import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_COURSES } from "@/prisma/demo/catalog";
import { dbHost, loadTargetEnv, parseArgs, uncoveredModels, WIPE_ORDER } from "@/prisma/demo/reset-tools";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "upcomer-seed-demo-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("seed-demo options", () => {
  it("reads every option", () => {
    expect(parseArgs([])).toEqual({ reset: false, wipeKeepAdmins: false, catalogOnly: false, adviceCmps271: false, yes: false });
    expect(parseArgs(["--env-file", ".env.railway", "--wipe-keep-admins", "--catalog-only", "--yes"]))
      .toEqual({ envFile: ".env.railway", reset: false, wipeKeepAdmins: true, catalogOnly: true, adviceCmps271: false, yes: true });
    expect(parseArgs(["--env-file", ".env.railway", "--advice-cmps271", "--yes"])).toMatchObject({ adviceCmps271: true, yes: true, catalogOnly: false });
    expect(parseArgs(["--env-file=.env.test", "--catalog-only"])).toMatchObject({ envFile: ".env.test", catalogOnly: true, yes: false });
    expect(parseArgs(["--reset"])).toMatchObject({ reset: true });
  });

  it("refuses unknown or conflicting options", () => {
    expect(() => parseArgs(["--wipe"])).toThrow(/Unknown option/);
    expect(() => parseArgs(["--env-file"])).toThrow(/needs a file path/);
    expect(() => parseArgs(["--env-file", "--yes"])).toThrow(/needs a file path/);
    expect(() => parseArgs(["--reset", "--wipe-keep-admins"])).toThrow(/can't be combined/);
    expect(() => parseArgs(["--yes"])).toThrow(/only applies/);
    expect(() => parseArgs(["--reset", "--advice-cmps271"])).toThrow(/can't be combined/);
    expect(() => parseArgs(["--advice-cmps271", "--wipe-keep-admins"])).toThrow(/can't be combined/);
  });
});

describe("--env-file", () => {
  it("takes DATABASE_URL from the file, replacing one already set", async () => {
    const file = path.join(dir, "target.env");
    await writeFile(file, "# target\nDATABASE_URL=\"postgresql://u:secret@target.example:5432/db\"\nOTHER=1\n");
    const env: Record<string, string | undefined> = { DATABASE_URL: "postgresql://u:p@dev.example/db" };
    loadTargetEnv({ envFile: file }, env);
    expect(env.DATABASE_URL).toBe("postgresql://u:secret@target.example:5432/db");
    expect(env.OTHER).toBeUndefined();
  });

  it("refuses a file without DATABASE_URL, or a missing file", async () => {
    const file = path.join(dir, "empty.env");
    await writeFile(file, "OTHER=1\nDATABASE_URL=\n");
    const env: Record<string, string | undefined> = { DATABASE_URL: "postgresql://u:p@dev.example/db" };
    expect(() => loadTargetEnv({ envFile: file }, env)).toThrow(/has no DATABASE_URL/);
    expect(() => loadTargetEnv({ envFile: path.join(dir, "missing.env") }, env)).toThrow(/does not exist/);
    expect(env.DATABASE_URL).toBe("postgresql://u:p@dev.example/db");
  });

  it("prints only the host of a database URL", () => {
    const host = dbHost("postgresql://admin:s3cret@db.example.net:6543/railway?sslmode=require");
    expect(host).toBe("db.example.net:6543");
    expect(dbHost("not a url")).not.toContain("not a url");
    expect(dbHost(undefined)).toBe("(no DATABASE_URL)");
  });
});

describe("wipe list", () => {
  it("covers every model, so a new table can't be skipped", () => {
    expect(uncoveredModels()).toEqual([]);
    expect(uncoveredModels(["User", "NewThing"])).toEqual(["newThing"]);
    expect(WIPE_ORDER).not.toContain("user");
    // Course has no delete action on its faculty, so it must be deleted first.
    expect(WIPE_ORDER.indexOf("course")).toBeLessThan(WIPE_ORDER.indexOf("faculty"));
  });
});

describe("catalog", () => {
  it("has CMPS271 with exactly one fixed professor", () => {
    const course = DEMO_COURSES.filter(item => item.code === "CMPS271");
    expect(course).toHaveLength(1);
    expect(course[0]).toMatchObject({
      name: "Principles of Software Engineering", faculty: "FAS",
      topics: ["Agile and Scrum", "Software Testing", "Microservices", "Security", "DevOps"],
      fixedProfessors: [{ id: "demo-prof-moustafa-nouriddine", name: "Moustafa Noureddine" }],
    });
    expect(DEMO_COURSES.filter(item => item.fixedProfessors?.length)).toHaveLength(1);
    expect(new Set(DEMO_COURSES.map(item => item.code)).size).toBe(DEMO_COURSES.length);
  });
});

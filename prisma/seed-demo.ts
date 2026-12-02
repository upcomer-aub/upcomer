// npm run db:seed-demo            fills the database with demo faculties, courses, professors, files, and students
// npm run db:seed-demo -- --reset  deletes only demo records (IDs starting with "demo-") and the demo PDFs
//
// Demo reset (a dry run unless --yes is given: it prints what it would do and changes nothing):
//   --env-file <path>     take DATABASE_URL from this file only (.env is then not read), e.g. --env-file .env.railway
//   --wipe-keep-admins    delete every row of every app table and every non-admin user; ADMIN users, their password
//                         hashes and sessions stay. One transaction. Stored PDFs and _prisma_migrations are untouched.
//   --catalog-only        add only the demo faculties, terms, courses, professors, and their links (no files, PDFs or
//                         students). Works on a database that already has data: a faculty or course code, a term,
//                         or a professor name (case ignored) that exists is reused; nothing existing is updated or deleted.
//   --advice-cmps271      add demo advice to the existing CMPS271 course: 6 demo students, 8 posts, helpful marks, and
//                         replies, each checked with the app's own advice rules. Adds only; never updates or deletes.
//   --yes                 apply. With both modes the wipe runs first, then the catalog:
//   npm run db:seed-demo -- --env-file .env.railway --wipe-keep-admins --catalog-only --yes
//
// Separate from prisma/seed.ts, which it never changes. Every record it creates has a "demo-" ID and the data is
// generated from a fixed seed, so running it again updates the same records instead of adding new ones.
// Each file is checked with the app's own upload rules before it is saved. It never writes log entries.
import { mkdir, readdir, rm, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import type { ExamType, FileCategory } from "@prisma/client";
import { createRng } from "../tests/reliability/rng";
import { DEMO_COURSES, DEMO_FACULTIES, FIRST_NAMES, LAST_NAMES, type DemoCourse, type FacultyCode } from "./demo/catalog";
import { ADVICE_COURSE_CODE, planAdviceSeed, SEED_COMMENTS, SEED_POSTS, SEED_STUDENTS } from "./demo/advice-cmps271";
import { planCatalog, type CatalogPlan, type DesiredCatalog, type ExistingCatalog } from "./demo/catalog-plan";
import { dbHost, loadTargetEnv, parseArgs, uncoveredModels, WIPE_ORDER, type SeedDemoArgs, type WipeModel } from "./demo/reset-tools";

// The target database is settled here, before the app's db module is loaded below.
let args: SeedDemoArgs;
try {
  args = parseArgs(process.argv.slice(2));
  loadTargetEnv(args);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
// The app modules below are loaded after this line, so nothing they do can persist a log entry.
process.env.LOG_PERSIST = "off";

const DEMO = "demo-";
const DEMO_FOLDER = "demo";
const FILE_COUNT = 600;
const PROFESSOR_COUNT = 40;
const STUDENT_COUNT = 20;
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || "upcomer-demo";
const STUDENT_DOMAIN = "demo.upcomer.test";
const TERM_NAMES = ["Fall", "Spring", "Summer"] as const;

const storageRoot = () => path.resolve(process.env.FILE_STORAGE_ROOT || "public/uploads");
const demoFolder = () => path.join(storageRoot(), DEMO_FOLDER);
const demoId = { startsWith: DEMO };

async function app() {
  const [{ db }, metadata, uploads, auth, advice] = await Promise.all([
    import("../lib/db"), import("../lib/file-metadata"), import("../lib/uploads"), import("../lib/auth"), import("../lib/advice"),
  ]);
  return {
    db, parseFileMetadata: metadata.parseFileMetadata, checkFileMetadata: metadata.checkFileMetadata, validateUploadFile: uploads.validateUploadFile,
    BCRYPT_COST: auth.BCRYPT_COST, PASSWORD_MIN_LENGTH: auth.PASSWORD_MIN_LENGTH, resolveScope: advice.resolveScope,
  };
}
type App = Awaited<ReturnType<typeof app>>;

// ---------- One-page PDFs ----------

// Helvetica in a PDF only covers plain ASCII here, so other characters are replaced.
const pdfText = (text: string) => text.replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[^\x20-\x7E]/g, "?").replace(/[()\\]/g, "\\$&");

export function demoPdf(lines: { text: string; size: number }[]) {
  let y = 740;
  const content = ["BT", "/F1 1 Tf"];
  for (const line of lines) {
    content.push(`/F1 ${line.size} Tf`, `1 0 0 1 72 ${y} Tm`, `(${pdfText(line.text)}) Tj`);
    y -= line.size + 14;
  }
  content.push("ET");
  const stream = content.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let output = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(output));
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(output);
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output, "latin1");
}

// ---------- Generated data ----------

const rng = createRng(2026);
const slug = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const pad = (value: number, length = 2) => String(value).padStart(length, "0");
// A plausible upload date inside the term.
function termDate(term: string, year: number) {
  const [month, span] = term === "Fall" ? [9, 3] : term === "Spring" ? [1, 4] : [6, 2];
  return new Date(Date.UTC(year, month + rng.int(0, span - 1), rng.int(1, 28), rng.int(8, 20), rng.int(0, 59)));
}
const weighted = <T>(items: [T, number][]) => {
  let roll = rng.next() * items.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [item, weight] of items) if ((roll -= weight) < 0) return item;
  return items[items.length - 1][0];
};

// 17 and 40 share no factor, so every professor gets a different last name.
const professorNames = Array.from({ length: PROFESSOR_COUNT }, (_, index) => `${FIRST_NAMES[index % FIRST_NAMES.length]} ${LAST_NAMES[(index * 17) % LAST_NAMES.length]}`);
const generatedProfessors = professorNames.map((name, index) => ({ id: `${DEMO}prof-${pad(index + 1)}`, name }));
// Professors the catalog names for a course (CMPS271); they teach only that course.
const fixedProfessors = [...new Map(DEMO_COURSES.flatMap(course => course.fixedProfessors ?? []).map(professor => [professor.id, professor])).values()];
const allProfessors = [...generatedProfessors, ...fixedProfessors];

function studentNames() {
  const names = new Set<string>();
  for (let index = 0; names.size < STUDENT_COUNT; index++) {
    const name = `${FIRST_NAMES[(index * 3 + 5) % FIRST_NAMES.length]} ${LAST_NAMES[(index * 11 + 3) % LAST_NAMES.length]}`;
    if (!professorNames.includes(name)) names.add(name);
  }
  return [...names];
}

// Professors teach within one faculty: each faculty gets professors in proportion to its courses, every course has a
// main professor, and some get a second one. Every professor ends up with 1 to 4 courses.
function assignProfessors(courses: { id: string; faculty: FacultyCode }[], professorIds: string[]) {
  const byFaculty = new Map<FacultyCode, string[]>();
  for (const course of courses) byFaculty.set(course.faculty, [...(byFaculty.get(course.faculty) ?? []), course.id]);
  const faculties = [...byFaculty.keys()];
  const shares = faculties.map(faculty => Math.max(1, Math.round((professorIds.length * byFaculty.get(faculty)!.length) / courses.length)));
  for (let index = 0; shares.reduce((a, b) => a + b, 0) !== professorIds.length; index = (index + 1) % shares.length) {
    const total = shares.reduce((a, b) => a + b, 0);
    if (total > professorIds.length && shares[index] > 1) shares[index]--;
    if (total < professorIds.length && shares[index] < byFaculty.get(faculties[index])!.length) shares[index]++;
  }
  const links: { courseId: string; professorId: string }[] = [];
  let next = 0;
  faculties.forEach((faculty, facultyIndex) => {
    const facultyCourses = byFaculty.get(faculty)!;
    const facultyProfessors = professorIds.slice(next, next + shares[facultyIndex]);
    next += shares[facultyIndex];
    const load = new Map(facultyProfessors.map(id => [id, 0]));
    facultyCourses.forEach((courseId, index) => {
      const professorId = facultyProfessors[index % facultyProfessors.length];
      links.push({ courseId, professorId });
      load.set(professorId, load.get(professorId)! + 1);
    });
    for (const courseId of facultyCourses) {
      if (!rng.chance(0.3)) continue;
      const second = facultyProfessors.filter(id => load.get(id)! < 4 && !links.some(link => link.courseId === courseId && link.professorId === id));
      if (!second.length) continue;
      const professorId = rng.pick(second);
      links.push({ courseId, professorId });
      load.set(professorId, load.get(professorId)! + 1);
    }
  });
  for (const professorId of professorIds) {
    const count = links.filter(link => link.professorId === professorId).length;
    if (count < 1 || count > 4) throw new Error(`Professor ${professorId} would teach ${count} courses.`);
  }
  return links;
}

const EXAM_TYPES: [ExamType, number][] = [["MIDTERM", 40], ["FINAL", 30], ["QUIZ", 20], ["OTHER", 10]];
function examTitle(type: ExamType) {
  if (type === "MIDTERM") return rng.pick(["Midterm Exam", "Midterm 1", "Midterm 2"]);
  if (type === "FINAL") return "Final Exam";
  if (type === "QUIZ") return `Quiz ${rng.int(1, 5)}`;
  return rng.pick(["Practice Exam", "Make-up Exam", "Sample Exam"]);
}
function materialTitle(topic: string) {
  return rng.pick([`Lecture Notes: ${topic}`, `Slides: ${topic}`, `Problem Set ${rng.int(1, 8)}: ${topic}`, `Review Sheet: ${topic}`, `Worked Examples: ${topic}`, `Lab Handout: ${topic}`]);
}

// ---------- Seed ----------

type CatalogCourse = DemoCourse & { id: string };
const courseId = (course: DemoCourse) => `${DEMO}course-${course.code.toLowerCase()}`;

// Generated professors for every course without fixed ones (the same draws as before CMPS271 was added), then the
// fixed links. Uses the random sequence, so it is called once per run.
function catalogLinks(courses: CatalogCourse[]) {
  const links = assignProfessors(courses.filter(course => !course.fixedProfessors?.length), generatedProfessors.map(professor => professor.id));
  for (const course of courses) for (const professor of course.fixedProfessors ?? []) links.push({ courseId: course.id, professorId: professor.id });
  return links;
}

// Faculties, terms, courses, professors, and who teaches what. Writes only what is missing or different, so running it
// again changes nothing.
async function seedCatalog(a: App) {
  const { db } = a;
  // Faculties: reuse one with the same code (from the normal seed or the admin pages), otherwise create a demo one.
  const facultyIds = new Map<FacultyCode, string>();
  for (const faculty of DEMO_FACULTIES) {
    const existing = await db.faculty.findUnique({ where: { code: faculty.code }, select: { id: true } });
    facultyIds.set(faculty.code, existing?.id ?? (await db.faculty.create({ data: { id: faculty.id, code: faculty.code, name: faculty.name } })).id);
  }

  // Terms: reuse Fall, Spring, and Summer; create a demo one only if it is missing.
  const termIds = new Map<string, string>();
  for (const name of TERM_NAMES) {
    const existing = await db.term.findUnique({ where: { name }, select: { id: true } });
    termIds.set(name, existing?.id ?? (await db.term.create({ data: { id: `${DEMO}term-${name.toLowerCase()}`, name } })).id);
  }

  // Courses: a code that already belongs to a non-demo course is left alone.
  const courses: CatalogCourse[] = [];
  for (const course of DEMO_COURSES) {
    const id = courseId(course);
    const taken = await db.course.findUnique({ where: { code: course.code }, select: { id: true, name: true, facultyId: true } });
    if (taken && taken.id !== id) {
      console.warn(`  Skipping ${course.code}: a non-demo course already uses that code.`);
      continue;
    }
    const data = { code: course.code, name: course.name, facultyId: facultyIds.get(course.faculty)! };
    const existing = taken ?? await db.course.findUnique({ where: { id }, select: { id: true, name: true, facultyId: true } });
    if (!existing) await db.course.create({ data: { id, ...data } });
    else if (!taken || existing.name !== data.name || existing.facultyId !== data.facultyId) await db.course.update({ where: { id }, data });
    courses.push({ ...course, id });
  }

  // Professors and who teaches what.
  for (const { id, name } of allProfessors) {
    const existing = await db.professor.findUnique({ where: { id }, select: { name: true } });
    if (!existing) await db.professor.create({ data: { id, name } });
    else if (existing.name !== name) await db.professor.update({ where: { id }, data: { name } });
  }
  const links = catalogLinks(courses);
  // Drop demo-to-demo links that are no longer generated; links involving a real course or professor are never touched.
  await db.courseProfessor.deleteMany({ where: { courseId: demoId, professorId: demoId, NOT: { OR: links.map(link => ({ courseId: link.courseId, professorId: link.professorId })) } } });
  await db.courseProfessor.createMany({ data: links, skipDuplicates: true });
  return { termIds, courses, links };
}

// ---------- Catalog only ----------

// The demo catalog in its own IDs. The links are generated for every catalog course, whatever the database holds.
function desiredCatalog(): DesiredCatalog {
  const courses = DEMO_COURSES.map(course => ({ ...course, id: courseId(course) }));
  return {
    faculties: DEMO_FACULTIES.map(({ id, code, name }) => ({ id, code, name })),
    terms: TERM_NAMES.map(name => ({ id: `${DEMO}term-${name.toLowerCase()}`, name })),
    courses: courses.map(course => ({ id: course.id, code: course.code, name: course.name, facultyCode: course.faculty })),
    professors: allProfessors,
    links: catalogLinks(courses),
  };
}

const emptyCatalog: ExistingCatalog = { faculties: [], terms: [], courses: [], professors: [], links: [] };
async function existingCatalog(a: App): Promise<ExistingCatalog> {
  const { db } = a;
  return {
    faculties: await db.faculty.findMany({ select: { id: true, code: true } }),
    terms: await db.term.findMany({ select: { id: true, name: true } }),
    courses: await db.course.findMany({ select: { id: true, code: true } }),
    professors: await db.professor.findMany({ select: { id: true, name: true } }),
    links: await db.courseProfessor.findMany({ select: { courseId: true, professorId: true } }),
  };
}

function printCatalogPlan(plan: CatalogPlan, applied: boolean) {
  const [add, skip] = applied ? ["Added", "Skipped"] : ["Will ADD", "Will SKIP"];
  const list = (items: string[]) => (items.length ? `: ${items.join(", ")}` : "");
  console.log("\nCatalog (no files, PDFs, students, or questions; existing records are reused and never changed):");
  console.log(`${add}:`);
  console.log(`  faculties               ${plan.faculties.add.length}${list(plan.faculties.add.map(faculty => faculty.code))}`);
  console.log(`  terms                   ${plan.terms.add.length}${list(plan.terms.add.map(term => term.name))}`);
  console.log(`  courses                 ${plan.courses.add.length}${list(plan.courses.add.map(course => course.code))}`);
  console.log(`  professors              ${plan.professors.add.length}${list(plan.professors.add.map(professor => professor.name))}`);
  console.log(`  course-professor links  ${plan.links.add.length}`);
  console.log(`${skip} (already exist):`);
  console.log(`  faculties               ${plan.faculties.skip.length}${list(plan.faculties.skip.map(item => item.key))}`);
  console.log(`  terms                   ${plan.terms.skip.length}${list(plan.terms.skip.map(item => item.key))}`);
  console.log(`  courses                 ${plan.courses.skip.length}${list(plan.courses.skip.map(item => item.key))}`);
  console.log(`  professors              ${plan.professors.skip.length}${list(plan.professors.skip.map(item => item.key))}`);
  console.log(`  course-professor links  ${plan.links.skip.length}`);
  if (plan.blocked.length) console.warn(`Not added (their demo ID belongs to a professor with another name; their courses get no link from them): ${plan.blocked.map(professor => professor.name).join(", ")}`);
}

// Adds only what is missing; createMany never updates, and skipDuplicates covers rows added meanwhile.
async function catalogOnly(a: App, { apply, afterWipe }: { apply: boolean; afterWipe: boolean }) {
  const plan = planCatalog(afterWipe ? emptyCatalog : await existingCatalog(a), desiredCatalog());
  if (apply) {
    await a.db.$transaction([
      a.db.faculty.createMany({ data: plan.faculties.add, skipDuplicates: true }),
      a.db.term.createMany({ data: plan.terms.add, skipDuplicates: true }),
      a.db.course.createMany({ data: plan.courses.add, skipDuplicates: true }),
      a.db.professor.createMany({ data: plan.professors.add, skipDuplicates: true }),
      a.db.courseProfessor.createMany({ data: plan.links.add, skipDuplicates: true }),
    ]);
  }
  printCatalogPlan(plan, apply);
}

async function seed(a: App) {
  const { db } = a;
  if (DEMO_PASSWORD.length < a.PASSWORD_MIN_LENGTH) throw new Error(`DEMO_PASSWORD must be at least ${a.PASSWORD_MIN_LENGTH} characters.`);
  const { termIds, courses, links } = await seedCatalog(a);
  const teachers = new Map<string, string[]>();
  for (const link of links) teachers.set(link.courseId, [...(teachers.get(link.courseId) ?? []), link.professorId]);

  // Files: every course gets at least one; the rest are spread at random. Titles are unique within a course.
  const titles = new Map<string, Set<string>>();
  const files = Array.from({ length: FILE_COUNT }, (_, index) => {
    const course = index < courses.length ? courses[index] : rng.pick(courses);
    const category: FileCategory = rng.chance(0.55) ? "EXAM" : "MATERIAL";
    const year = rng.int(2019, 2025);
    const term = weighted<string>([["Fall", 45], ["Spring", 45], ["Summer", 10]]);
    const topic = rng.pick(course.topics);
    const examType = category === "EXAM" ? weighted(EXAM_TYPES) : undefined;
    const used = titles.get(course.id) ?? new Set<string>();
    let title = category === "EXAM" ? `${examTitle(examType!)} — ${term} ${year}` : materialTitle(topic);
    if (used.has(title) && category === "MATERIAL") title = `${title} (${term} ${year})`;
    for (let version = 0; used.has(title); version++) title = `${title.replace(/ \(Version [A-Z]\)$/, "")} (Version ${"BCDEFGH"[version]})`;
    used.add(title);
    titles.set(course.id, used);
    const id = `${DEMO}file-${pad(index + 1, 4)}`;
    return {
      id, course, category, title, year, term, topic, examType, professorId: rng.pick(teachers.get(course.id)!), createdAt: termDate(term, year),
      originalFileName: `${course.code.toLowerCase()}-${slug(title)}.pdf`, storageKey: `${DEMO_FOLDER}/${id}.pdf`,
    };
  });

  await mkdir(demoFolder(), { recursive: true });
  const professorName = new Map(allProfessors.map(professor => [professor.id, professor.name]));
  for (let start = 0; start < files.length; start += 25) {
    await Promise.all(files.slice(start, start + 25).map(async file => {
      const bytes = demoPdf([
        { text: "Upcomer demo document", size: 11 },
        { text: `${file.course.code} - ${file.course.name}`, size: 20 },
        { text: file.title, size: 16 },
        { text: `${file.term} ${file.year}`, size: 13 },
        { text: `Professor: ${professorName.get(file.professorId)}`, size: 12 },
        { text: `Topic: ${file.topic}`, size: 12 },
        { text: "Generated sample for demonstration only. Not real course material.", size: 10 },
      ]);
      // The same checks an admin upload goes through.
      const fields: Record<string, string> = {
        courseId: file.course.id, professorId: file.professorId, year: String(file.year), termId: termIds.get(file.term)!, topic: file.topic, examType: file.examType ?? "",
      };
      const parsed = a.parseFileMetadata({ get: (name: string) => fields[name] ?? null }, file.category);
      if (!parsed.ok) throw new Error(`${file.id} fails the upload rules: ${parsed.error}`);
      const invalid = await a.checkFileMetadata(parsed.metadata);
      if (invalid) throw new Error(`${file.id} fails the upload rules: ${invalid}`);
      const { mimeType } = a.validateUploadFile(file.originalFileName, bytes);
      if (file.title.length > 150) throw new Error(`${file.id} has a title longer than 150 characters.`);

      await writeFile(path.join(storageRoot(), file.storageKey), bytes);
      const data = {
        courseId: file.course.id, professorId: file.professorId, title: file.title, originalFileName: file.originalFileName, storageKey: file.storageKey,
        category: file.category, year: file.year, termId: termIds.get(file.term)!, examType: file.examType ?? null, topic: file.topic,
        mimeType, sizeBytes: bytes.length, createdAt: file.createdAt,
      };
      await db.courseFile.upsert({ where: { id: file.id }, update: data, create: { id: file.id, ...data } });
    }));
  }
  // Demo files from an earlier, larger run.
  const fileIds = new Set(files.map(file => file.id));
  await db.courseFile.deleteMany({ where: { id: { startsWith: `${DEMO}file-`, notIn: [...fileIds] } } });
  for (const name of await readdir(demoFolder())) {
    if (/^demo-file-\d+\.pdf$/.test(name) && !fileIds.has(name.replace(/\.pdf$/, ""))) await rm(path.join(demoFolder(), name));
  }

  // Students, each with several courses in My Courses.
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, a.BCRYPT_COST);
  const students = studentNames().map((name, index) => ({
    id: `${DEMO}student-${pad(index + 1)}`, name, email: `${slug(name).replace(/-/g, ".")}@${STUDENT_DOMAIN}`,
  }));
  for (const student of students) {
    await db.user.upsert({ where: { id: student.id }, update: { name: student.name, email: student.email, passwordHash }, create: { ...student, passwordHash } });
    const picked = new Set<string>();
    for (const target = rng.int(3, 7); picked.size < target;) picked.add(rng.pick(courses).id);
    const now = Date.now();
    await db.userCourse.createMany({
      data: [...picked].map(courseId => ({ userId: student.id, courseId, createdAt: new Date(now - rng.int(1, 120) * 86_400_000) })),
      skipDuplicates: true,
    });
  }
  return students;
}

// ---------- Advice for CMPS271 ----------

async function adviceCmps271(a: App, apply: boolean) {
  const { db } = a;
  const course = await db.course.findUnique({ where: { code: ADVICE_COURSE_CODE }, select: { id: true, code: true, name: true } });
  if (!course) throw new Error(`Course ${ADVICE_COURSE_CODE} does not exist. This mode never creates it.`);
  const published = { courseId: course.id, status: "PUBLISHED" as const };
  const [finals, topicRows] = await Promise.all([
    db.courseFile.findMany({ where: { ...published, category: "EXAM", examType: "FINAL" }, select: { id: true, title: true, year: true, term: { select: { id: true, name: true } } } }),
    db.courseFile.findMany({ where: { ...published, topic: { not: null } }, select: { topic: true } }),
  ]);
  const studentIds = SEED_STUDENTS.map(student => student.id);
  const adviceIds = SEED_POSTS.map(post => post.id);
  const [users, advice, votes, comments] = await Promise.all([
    db.user.findMany({ where: { OR: [{ id: { in: studentIds } }, { email: { in: SEED_STUDENTS.map(student => student.email) } }] }, select: { id: true, email: true } }),
    db.advice.findMany({ where: { id: { in: adviceIds } }, select: { id: true } }),
    db.adviceVote.findMany({ where: { adviceId: { in: adviceIds } }, select: { adviceId: true, userId: true } }),
    db.adviceComment.findMany({ where: { id: { in: SEED_COMMENTS.map(comment => comment.id) } }, select: { id: true } }),
  ]);
  const plan = planAdviceSeed(
    { users, adviceIds: advice.map(row => row.id), votes, commentIds: comments.map(row => row.id) },
    {
      courseId: course.id, courseCode: course.code, now: new Date(),
      finals: finals.map(file => ({ id: file.id, title: file.title, year: file.year, termId: file.term?.id ?? null, termName: file.term?.name ?? null })),
      publishedTopics: topicRows.flatMap(row => (row.topic ? [row.topic] : [])),
    },
  );
  // Every new post's scope, through the same check the publish form uses.
  const scopes = new Map<string, NonNullable<Awaited<ReturnType<App["resolveScope"]>>>>();
  for (const post of plan.posts.add) {
    const scope = await a.resolveScope(course, post.scopePlan.kind, post.scopePlan.value);
    if (scope) scopes.set(post.id, scope);
    else plan.blocked.push(`${post.id}: the app refuses its ${post.scopePlan.kind} scope`);
  }

  const name = new Map(SEED_STUDENTS.map(student => [student.id, student.name]));
  const marks = (id: string) => SEED_POSTS.find(post => post.id === id)!.helpfulFrom.length;
  const [add, skip] = apply ? ["Added", "Skipped"] : ["Will ADD", "Will SKIP"];
  console.log(`\nAdvice for ${course.code} ${course.name} (adds only; nothing is updated or deleted):`);
  console.log(`Published Finals: ${finals.length ? finals.map(file => `${file.title}${file.year ? ` (${file.year})` : ""}${file.term ? `, ${file.term.name}` : ""}`).join("; ") : "none"}`);
  console.log(`${add}:`);
  console.log(`  demo students  ${plan.users.add.length}${plan.users.add.length ? `: ${plan.users.add.map(student => `${student.name} <${student.email}>`).join(", ")}` : ""}`);
  console.log(`  posts          ${plan.posts.add.length}`);
  for (const post of plan.posts.add) {
    const scope = scopes.get(post.id);
    const where = scope ? `${scope.scopeKind}${scope.scopeKind === "COURSE" ? "" : `: ${scope.scopeLabel}`}` : `${post.scopePlan.kind} (refused)`;
    console.log(`    ${post.id.padEnd(22)} ${String(marks(post.id)).padStart(1)} helpful  ${where.padEnd(34)} ${post.isAnonymous ? "anonymous" : name.get(post.authorId)}  "${post.title}"${post.resourceUrl ? "  + link" : ""}${post.scopePlan.fellBack ? `  (whole course: ${post.scopePlan.fellBack})` : ""}`);
  }
  console.log(`  helpful marks  ${plan.votes.add.length}`);
  console.log(`  replies        ${plan.comments.add.length}`);
  console.log(`${skip} (already exist):`);
  console.log(`  demo students  ${plan.users.skip.length}`);
  console.log(`  posts          ${plan.posts.skip.length}`);
  console.log(`  helpful marks  ${plan.votes.skip}`);
  console.log(`  replies        ${plan.comments.skip.length}`);
  if (plan.blocked.length) {
    console.log(`Cannot be written yet${apply ? "" : " (--yes would refuse)"}:`);
    for (const reason of plan.blocked) console.log(`  - ${reason}`);
  }
  if (!apply) return;
  if (plan.blocked.length) throw new Error("Nothing was written: fix the problems above first.");
  if (DEMO_PASSWORD.length < a.PASSWORD_MIN_LENGTH) throw new Error(`DEMO_PASSWORD must be at least ${a.PASSWORD_MIN_LENGTH} characters.`);
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, a.BCRYPT_COST);
  await db.$transaction(async tx => {
    await tx.user.createMany({ data: plan.users.add.map(student => ({ ...student, passwordHash })), skipDuplicates: true });
    for (const post of plan.posts.add) {
      await tx.advice.create({ data: {
        id: post.id, courseId: course.id, authorId: post.authorId, isAnonymous: post.isAnonymous, ...scopes.get(post.id)!,
        title: post.title, body: post.body, resourceUrl: post.resourceUrl ?? null, resourceTitle: post.resourceTitle ?? null, createdAt: post.createdAt,
      } });
    }
    await tx.adviceVote.createMany({ data: plan.votes.add, skipDuplicates: true });
    await tx.adviceComment.createMany({ data: plan.comments.add.map(comment => ({ id: comment.id, adviceId: comment.adviceId, authorId: comment.authorId, body: comment.body, createdAt: comment.createdAt })), skipDuplicates: true });
  }, { maxWait: 30_000, timeout: 120_000 });
  if (plan.users.add.length) console.log(`\nDemo student logins: ${plan.users.add.map(student => student.email).join(", ")} (password: the DEMO_PASSWORD env var, default "upcomer-demo")`);
}

// ---------- Wipe, keeping admins ----------

type Table = { count: () => Promise<number>; deleteMany: () => Promise<{ count: number }> };
const table = (client: object, model: WipeModel) => (client as Record<WipeModel, Table>)[model];
const notAdmin = { NOT: { role: "ADMIN" as const } };
type Client = Pick<App["db"], "user" | "session" | "passwordResetToken">;

// Rows that are not kept: every row of the wiped tables, and the non-admin users with their sessions and reset links.
async function wipeCounts(client: Client) {
  const counts: [string, number][] = [
    ["User (non-admin)", await client.user.count({ where: notAdmin })],
    ["Session (non-admin)", await client.session.count({ where: { user: notAdmin } })],
    ["PasswordResetToken (non-admin)", await client.passwordResetToken.count({ where: { user: notAdmin } })],
  ];
  for (const model of WIPE_ORDER) counts.push([model[0].toUpperCase() + model.slice(1), await table(client, model).count()]);
  return counts;
}

async function wipeKeepAdmins(a: App, apply: boolean) {
  const { db } = a;
  const unknown = uncoveredModels();
  if (unknown.length) throw new Error(`Wipe stopped: ${unknown.join(", ")} not in the wipe list (WIPE_ORDER in prisma/demo/reset-tools.ts).`);
  const admins = await db.user.count({ where: { role: "ADMIN" } });
  if (!admins) throw new Error("Wipe stopped: there is no ADMIN user, so nobody could log in afterwards.");

  const before = await wipeCounts(db);
  console.log(`\nWipe${apply ? "" : " (would delete)"}: rows per table`);
  for (const [name, count] of before) console.log(`  ${name.padEnd(32)} ${count}`);
  console.log(`  ${"Total".padEnd(32)} ${before.reduce((sum, [, count]) => sum + count, 0)}`);
  console.log(`Kept: ${admins} admin user(s) with their password hashes and sessions. Stored PDFs and _prisma_migrations are not touched.`);
  if (!apply) return;

  await db.$transaction(async tx => {
    // Their sessions, reset links, My Courses, progress, and other personal rows go with them (cascade).
    await tx.user.deleteMany({ where: notAdmin });
    for (const model of WIPE_ORDER) await table(tx, model).deleteMany();
    const left = (await wipeCounts(tx)).filter(([, count]) => count > 0);
    const adminsAfter = await tx.user.count({ where: { role: "ADMIN" } });
    // Anything unexpected rolls the whole wipe back.
    if (left.length || adminsAfter !== admins) {
      throw new Error(`Wipe rolled back, nothing changed: ${left.map(([name, count]) => `${count} ${name} left`).join(", ") || "all tables empty"}; admins ${admins} -> ${adminsAfter}.`);
    }
  }, { maxWait: 30_000, timeout: 300_000 });
  console.log("Wipe done.");
}

// ---------- Reset ----------

// Non-demo records that depend on demo ones. Deleting the demo records would delete or change these, so reset stops.
async function dependents(a: App) {
  const { db } = a;
  const notDemo = { NOT: { id: demoId } };
  const [files, enrollments, courseLinks, courses] = await Promise.all([
    db.courseFile.count({ where: { ...notDemo, OR: [{ courseId: demoId }, { professorId: demoId }, { termId: demoId }] } }),
    db.userCourse.count({ where: { courseId: demoId, NOT: { userId: demoId } } }),
    db.courseProfessor.count({ where: { OR: [{ courseId: demoId, NOT: { professorId: demoId } }, { professorId: demoId, NOT: { courseId: demoId } }] } }),
    db.course.count({ where: { ...notDemo, facultyId: demoId } }),
  ]);
  return Object.entries({ files, "My Courses entries of real users": enrollments, "course-professor links": courseLinks, courses }).filter(([, count]) => count > 0);
}

async function reset(a: App) {
  const { db } = a;
  const blocking = await dependents(a);
  if (blocking.length) {
    console.error(`Reset stopped: these non-demo records depend on demo data and would be deleted or changed: ${blocking.map(([name, count]) => `${count} ${name}`).join(", ")}.`);
    console.error("Remove or reassign them first (for example in /admin/files), then run the reset again.");
    process.exitCode = 1;
    return;
  }
  const [users, files, links, courses, professors, faculties, terms] = await db.$transaction([
    // Sessions and My Courses entries of demo students go with them (cascade).
    db.user.deleteMany({ where: { id: demoId } }),
    db.courseFile.deleteMany({ where: { id: demoId } }),
    db.courseProfessor.deleteMany({ where: { OR: [{ courseId: demoId }, { professorId: demoId }] } }),
    db.course.deleteMany({ where: { id: demoId } }),
    db.professor.deleteMany({ where: { id: demoId } }),
    db.faculty.deleteMany({ where: { id: demoId } }),
    db.term.deleteMany({ where: { id: demoId } }),
  ]);
  let pdfs = 0;
  const names = await readdir(demoFolder()).catch(() => [] as string[]);
  for (const name of names.filter(item => /^demo-.*\.pdf$/.test(item))) {
    await rm(path.join(demoFolder(), name));
    pdfs++;
  }
  // Only removes the folder when nothing else is in it.
  await rmdir(demoFolder()).catch(() => undefined);
  console.log(`Removed demo data: ${users.count} students, ${files.count} files (${pdfs} PDFs), ${links.count} course-professor links, ${courses.count} courses, ${professors.count} professors, ${faculties.count} faculties, ${terms.count} terms.`);
}

// ---------- Counts ----------

async function counts(a: App) {
  const { db } = a;
  const pair = async (model: { count: (args?: { where: { id: typeof demoId } }) => Promise<number> }) => `${await model.count()} (${await model.count({ where: { id: demoId } })} demo)`;
  return {
    faculties: await pair(db.faculty), courses: await pair(db.course), professors: await pair(db.professor), terms: await pair(db.term),
    files: await pair(db.courseFile), users: await pair(db.user),
    "course-professor links": String(await db.courseProfessor.count()),
    "My Courses entries": `${await db.userCourse.count()} (${await db.userCourse.count({ where: { userId: demoId } })} demo)`,
    "log entries": String(await db.logEntry.count()),
  };
}

async function main() {
  const a = await app();
  try {
    if (args.adviceCmps271) {
      console.log(`Database: ${dbHost(process.env.DATABASE_URL)}`);
      console.log(args.yes ? "Applying (--yes)." : "DRY RUN: nothing will be changed. Add --yes to apply.");
      if (args.catalogOnly) await catalogOnly(a, { apply: args.yes, afterWipe: false });
      await adviceCmps271(a, args.yes);
      if (!args.yes) console.log("\nDRY RUN: nothing changed.");
    } else if (args.wipeKeepAdmins || args.catalogOnly) {
      console.log(`Database: ${dbHost(process.env.DATABASE_URL)}`);
      console.log(args.yes ? "Applying (--yes)." : "DRY RUN: nothing will be changed. Add --yes to apply.");
      if (args.wipeKeepAdmins) await wipeKeepAdmins(a, args.yes);
      // A dry run of both counts the catalog against the empty database the wipe would leave.
      if (args.catalogOnly) await catalogOnly(a, { apply: args.yes, afterWipe: args.wipeKeepAdmins && !args.yes });
      if (!args.yes) console.log("\nDRY RUN: nothing changed.");
    } else if (args.reset) {
      await reset(a);
    } else {
      console.log("Seeding demo data…");
      const students = await seed(a);
      console.log("\nDemo logins (password for all: the DEMO_PASSWORD env var, default \"upcomer-demo\"):");
      for (const student of students) console.log(`  ${student.email.padEnd(40)} ${student.name}`);
      console.log(`  Password: ${DEMO_PASSWORD}`);
    }
    console.log("\nDatabase counts (total, demo):");
    for (const [name, value] of Object.entries(await counts(a))) console.log(`  ${name.padEnd(24)} ${value}`);
  } finally {
    await a.db.$disconnect();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

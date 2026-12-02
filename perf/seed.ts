import { PrismaClient, type Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { BCRYPT_COST } from "../lib/auth";
import { COURSE_ID, PERF_DOMAIN, perfEmail, perfName, QUESTIONS_PER_EXAM, seedAllowed, seedUsers } from "./guard";

// npm run perf:seed: the students, enrollments and mock exams the load tests use. It runs only as the perf environment's
// pre-deploy step, after db:seed, and refuses every other place. Running it again resets the same records.

// Rows are written in batches, so a large PERF_SEED_USERS does not build one huge query. The password is hashed once and
// shared, as every student uses the same one.
const BATCH = 500;
const batches = <T>(items: T[]) => Array.from({ length: Math.ceil(items.length / BATCH) }, (_, index) => items.slice(index * BATCH, (index + 1) * BATCH));

async function main() {
  if (!seedAllowed(process.env)) throw new Error("Refused: perf:seed runs only in Railway's perf environment, with PERF_SEED_ALLOW=perf.");
  const password = process.env.PERF_STUDENT_PASSWORD;
  if (!password || password.length < 12) throw new Error("PERF_STUDENT_PASSWORD must be set, with at least 12 characters.");
  const users = seedUsers(process.env.PERF_SEED_USERS);
  const db = new PrismaClient();
  try {
    // A database that has students of its own is not the perf database, whatever the variables say.
    const others = await db.user.count({ where: { role: "STUDENT", email: { not: { endsWith: `@${PERF_DOMAIN}` } } } });
    if (others > 0) throw new Error("Refused: this database has students that perf:seed did not create.");
    const courses = await db.course.findMany({ select: { id: true }, orderBy: { id: "asc" }, take: 3 });
    if (!courses.some(course => course.id === COURSE_ID)) throw new Error("Run db:seed first.");

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    await db.user.deleteMany({ where: { email: { endsWith: `@${PERF_DOMAIN}` } } });
    for (const indexes of batches(Array.from({ length: users }, (_, index) => index + 1))) {
      await db.user.createMany({ data: indexes.map(index => ({ id: perfName(index), email: perfEmail(index), name: `Perf Student ${index}`, passwordHash })) });
      await db.userCourse.createMany({ data: indexes.flatMap(index => courses.map(course => ({ userId: perfName(index), courseId: course.id }))) });
      await db.mockExam.createMany({ data: indexes.map((index): Prisma.MockExamCreateManyInput => ({
        id: `${perfName(index)}-mock`, userId: perfName(index), courseId: COURSE_ID, topicKeys: [], topics: [], length: QUESTIONS_PER_EXAM, difficulty: "MIXED",
      })) });
      await db.mockExamQuestion.createMany({ data: indexes.flatMap(index => Array.from({ length: QUESTIONS_PER_EXAM }, (_, question) => ({
        id: `${perfName(index)}-q${question + 1}`, mockExamId: `${perfName(index)}-mock`, position: question + 1,
        text: `Load test question ${question + 1}: explain how a router forwards a packet, and name the fields it reads.`, paperCount: 1, totalPapers: 2, sourcePapers: [],
      }))) });
    }
    console.log(`perf:seed: ${users} students, ${courses.length} courses each, one mock exam each.`);
  } finally {
    await db.$disconnect();
  }
}

main().catch(error => {
  // Prisma's messages can hold values, so only this script's own messages are printed.
  console.error(error instanceof Error && error.name === "Error" ? error.message : `perf:seed failed: ${error instanceof Error ? error.name : "Unknown"}`);
  process.exitCode = 1;
});

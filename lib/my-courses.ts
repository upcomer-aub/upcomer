import { db } from "@/lib/db";
import { logError } from "@/lib/logger";

export type AddCourseResult = "added" | "already_added" | "not_found";
export type RemoveCourseResult = "removed" | "not_in_list";

const errorType = (error: unknown) => (error instanceof Error ? error.name : "Unknown");
const isUniqueViolation = (error: unknown) => typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";

export async function addCourseToMyCourses(userId: string, courseId: string): Promise<AddCourseResult> {
  try {
    const course = await db.course.findUnique({ where: { id: courseId }, select: { id: true } });
    if (!course) return "not_found";
    await db.userCourse.create({ data: { userId, courseId } });
    return "added";
  } catch (error) {
    if (isUniqueViolation(error)) return "already_added";
    logError("my_courses_add_failed", { userId, courseId, errorType: errorType(error) }, error);
    throw error;
  }
}

export async function getMyCourses(userId: string) {
  try {
    const enrollments = await db.userCourse.findMany({
      where: { userId },
      include: { course: { include: { faculty: true, professors: { include: { professor: true } } } } },
      orderBy: { createdAt: "desc" },
    });
    return enrollments.map(enrollment => enrollment.course);
  } catch (error) {
    logError("my_courses_retrieval_failed", { userId, errorType: errorType(error) }, error);
    throw error;
  }
}

// Task 2 (C6): whether a course is already in the student's My Courses, so the course page shows that instead of an
// "Add" button that would do nothing. A failed read only costs the hint: the page falls back to the button, and adding
// again still answers "Already in My Courses."
export async function isInMyCourses(userId: string, courseId: string) {
  try {
    return (await db.userCourse.count({ where: { userId, courseId } })) > 0;
  } catch (error) {
    logError("my_courses_retrieval_failed", { userId, courseId, errorType: errorType(error) }, error);
    return false;
  }
}

// Task 2 (C8, US-07): removes the course from this user's My Courses: only the row for this user and this course. The
// student's progress, marks, practice and learning data are kept (they do not depend on this row), so adding the course
// again brings everything back. Removing a course that is not in the list changes nothing and is not an error (a second
// click, or a stale page).
export async function removeCourseFromMyCourses(userId: string, courseId: string): Promise<RemoveCourseResult> {
  try {
    const { count } = await db.userCourse.deleteMany({ where: { userId, courseId } });
    return count > 0 ? "removed" : "not_in_list";
  } catch (error) {
    logError("my_courses_remove_failed", { userId, courseId, errorType: errorType(error) }, error);
    throw error;
  }
}

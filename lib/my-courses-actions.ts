"use server";

import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { addCourseToMyCourses, removeCourseFromMyCourses } from "@/lib/my-courses";

export async function addCourseAction(formData: FormData) {
  const courseId = String(formData.get("courseId") ?? "");
  const user = await requireUser(`/courses/${courseId}`);
  const result = await addCourseToMyCourses(user.id, courseId);
  if (result === "not_found") notFound();
  redirect(`/courses/${courseId}?added=${result === "added" ? "1" : "already"}`);
}

// Task 2 (C8, US-07): remove a course from the logged-in user's My Courses. The user comes from the session only; the form
// names just the course, and where to go back to: the course page, or else My Courses. No confirmation: adding the
// course again undoes it, with the progress kept.
export async function removeCourseAction(formData: FormData) {
  const courseId = String(formData.get("courseId") ?? "");
  const fromCourse = formData.get("from") === "course";
  const coursePage = `/courses/${encodeURIComponent(courseId)}`;
  const user = await requireUser(fromCourse ? coursePage : "/my-courses");
  await removeCourseFromMyCourses(user.id, courseId);
  redirect(fromCourse ? `${coursePage}?removed=1` : `/my-courses?removed=${encodeURIComponent(courseId)}`);
}

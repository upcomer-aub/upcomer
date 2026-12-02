"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { examTypeFromSlug, examTypeSlug } from "@/lib/file-metadata-rules";
import { generateWalkthrough } from "@/lib/walkthroughs";

// US-51: "Generate walkthrough" / "Try again" on a past-exam question. The student is always the session's (requireUser()
// before anything else runs; a user ID in the form is never read). Afterwards the student comes back to the walkthrough page;
// a refusal adds only its reason code, which the page turns into a fixed message, and "mock" is kept when it was sent.
export async function generateWalkthroughAction(formData: FormData) {
  const courseId = String(formData.get("courseId") ?? "");
  const questionId = String(formData.get("questionId") ?? "");
  const route = `/courses/${encodeURIComponent(courseId)}/questions/${encodeURIComponent(questionId)}/walkthrough`;
  const user = await requireUser(route);
  const result = await generateWalkthrough(user.id, courseId, questionId);
  // Opened from a mock exam, the page keeps it for its back link (fix list L3); the page checks it is the student's own.
  const mock = String(formData.get("mock") ?? "");
  const query = new URLSearchParams(result.ok ? {} : { error: result.error });
  if (mock) query.set("mock", mock);
  // Opened from one exam type's Upcomer Exam, the back link returns there; only a known slug is kept.
  const exam = examTypeFromSlug(formData.get("exam"));
  if (exam) query.set("exam", examTypeSlug(exam));
  redirect(query.size ? `${route}?${query}` : route);
}

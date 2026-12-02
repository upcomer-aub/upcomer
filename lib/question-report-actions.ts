"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { reportQuestion } from "@/lib/question-reports";
import { examTypeFromSlug, examTypeSlug } from "@/lib/file-metadata-rules";
import { readString } from "@/lib/text";

// A student reports a question from the Upcomer Exam (US-23) and comes back to the same question with the outcome, shown in
// its card.
// The note is never put in the URL.
export async function reportQuestionAction(formData: FormData) {
  const route = `/courses/${encodeURIComponent(String(formData.get("courseId") ?? ""))}/exam`;
  const user = await requireUser(route);
  // Null characters are dropped (fix list T1): PostgreSQL refuses them, and the report would fail.
  const result = await reportQuestion(user.id, {
    groupId: readString(formData, "groupId"), reason: readString(formData, "reason"), note: readString(formData, "note"),
  });
  const position = Number(formData.get("position"));
  const valid = Number.isInteger(position) && position > 0;
  // Next.js drops the #question-N of a redirect after a server action, so "at" also names the question: the page shows the
  // outcome in that question's card and scrolls back to it (fix list L2), like a mark done.
  // The chosen exam type comes back only as a known slug, never as what the form sent.
  const exam = examTypeFromSlug(formData.get("exam"));
  const query = new URLSearchParams(exam ? { exam: examTypeSlug(exam) } : {});
  if (result.ok) query.set("reported", "1"); else query.set("report_error", result.error);
  if (valid) query.set("at", String(position));
  redirect(`${route}?${query}${valid ? `#question-${position}` : ""}`);
}

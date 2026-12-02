"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getProcessingOutcome } from "@/lib/exam-precheck";
import { reviewSubmission } from "@/lib/submission-review";

const ROUTE = "/admin/submissions";

// Both actions return to the queue page the admin was on. The rejection reason is never put in the URL.
function back(formData: FormData, outcome: string) {
  const page = Number(formData.get("page"));
  return `${ROUTE}?${outcome}${Number.isInteger(page) && page > 1 ? `&page=${page}` : ""}`;
}

export async function publishSubmissionAction(formData: FormData) {
  const admin = await requireAdmin(ROUTE);
  const id = String(formData.get("id") ?? "");
  const result = await reviewSubmission(admin.id, "publish", id);
  if (!result.ok) redirect(back(formData, `error=${result.error}`));
  // Task 2 (C3, QA 5.1): never claim questions were added when none were. An exam is processed while it is published, so
  // its run is finished here. When it failed, the queue says so with the reason (a fixed code, never file content); any
  // other outcome keeps the usual "Published" address and notice.
  const outcome = await getProcessingOutcome(id);
  const failed = outcome && !outcome.ok ? `&processing=failed&reason=${encodeURIComponent(outcome.reason)}` : "";
  redirect(back(formData, `published=1${failed}`));
}

export async function rejectSubmissionAction(formData: FormData) {
  const admin = await requireAdmin(ROUTE);
  const result = await reviewSubmission(admin.id, "reject", String(formData.get("id") ?? ""), String(formData.get("reason") ?? ""));
  redirect(back(formData, result.ok ? "rejected=1" : `error=${result.error}`));
}

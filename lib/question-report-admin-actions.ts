"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { closeReportGroup } from "@/lib/question-reports";

// An admin resolves or dismisses a reported question's open reports (fix list S1) and comes back to the same queue page
// with the outcome. A student, or a visitor, never reaches the service: requireAdmin() shows them the not-found page or
// the login page.
export async function closeQuestionReportsAction(formData: FormData) {
  const route = "/admin/reports";
  const admin = await requireAdmin(route);
  const result = await closeReportGroup(admin.id, {
    decision: String(formData.get("decision") ?? ""),
    groupId: String(formData.get("groupId") ?? ""),
    reportIds: formData.getAll("reportId").filter((value): value is string => typeof value === "string"),
  });
  const page = Number(formData.get("page"));
  const back = Number.isInteger(page) && page > 1 ? `page=${page}&` : "";
  redirect(`${route}?${back}${result.ok ? `${result.decision === "resolve" ? "resolved" : "dismissed"}=1` : `error=${result.error}`}`);
}

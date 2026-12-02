import { getCurrentUser } from "@/lib/auth";
import { processExamFile } from "@/lib/exam-processing";
import { logError } from "@/lib/logger";
import { saveSubmission, submissionMessage } from "@/lib/submissions";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-rules";
import { isOfferedExamType } from "@/lib/file-metadata-rules";
import { detectTypeOfRefusedUpload, parseUploadForm, saveUpload, UploadError } from "@/lib/uploads";
import type { DetectedExamType } from "@/lib/exam-type-detection";

export const runtime = "nodejs";

const ROUTE = "POST /api/submissions";
// Room for the text fields and multipart boundaries around the file itself.
const FORM_OVERHEAD_BYTES = 1024 * 1024;

// The submit page posts here as a plain form, so every answer is a redirect: to My Submissions, or back to the form
// with the reason. Only IDs and the category go back into the URL, never what the student typed. The location is relative,
// so the browser stays on the host it used; the server's own URL (for example localhost behind a proxy) would drop the session.
// Fix list U7: the form's script asks for JSON (Accept: application/json) and gets the same answers as data, so a refusal
// leaves the page and every typed field as they are: { ok: true, location } or { ok: false, reason, message }. A message is
// one of the fixed texts of submissionMessage, never what was typed.
type Reply = { json: boolean };
const see = (reply: Reply, location: string, ok = true) =>
  reply.json ? Response.json({ ok, location }) : new Response(null, { status: 303, headers: { Location: location } });

// A refused exam without its type comes back with the detected type (a fixed enum value and where it was found), for the
// form to pre-select; nothing was saved.
function backToForm(reply: Reply, reason: string, courseId?: string, category?: string, status = 400, detected?: DetectedExamType | null) {
  if (reply.json) return Response.json({ ok: false, reason, message: submissionMessage(reason), ...(detected !== undefined && { detected }) }, { status });
  const query = new URLSearchParams({ error: reason });
  if (courseId) query.set("courseId", courseId);
  if (category) query.set("category", category);
  if (detected && isOfferedExamType(detected.type)) {
    query.set("examType", detected.type);
    query.set("detectedFrom", detected.from);
  }
  return see(reply, `/submit?${query}`);
}

export async function POST(request: Request) {
  const reply = { json: (request.headers.get("accept") ?? "").includes("application/json") };
  const user = await getCurrentUser();
  if (!user) {
    logError("unauthorized_access", { route: ROUTE, role: "anonymous" });
    return see(reply, `/login?next=${encodeURIComponent("/submit")}`, false);
  }
  if (Number(request.headers.get("content-length")) > MAX_UPLOAD_BYTES + FORM_OVERHEAD_BYTES) {
    logError("submission_refused", { reason: "file_too_large", userId: user.id });
    return backToForm(reply, "file_too_large", undefined, undefined, 413);
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    logError("submission_refused", { reason: "invalid_form", userId: user.id });
    return backToForm(reply, "invalid_form");
  }
  const rawCourseId = form.get("courseId");
  const rawCategory = form.get("category");
  const courseId = typeof rawCourseId === "string" && rawCourseId ? rawCourseId.slice(0, 100) : undefined;
  const category = rawCategory === "EXAM" || rawCategory === "MATERIAL" ? rawCategory : undefined;
  const context = { courseId, resourceCategory: category, userId: user.id };
  try {
    const { file, ...fields } = parseUploadForm(form);
    const input = { ...fields, fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
    // Task 2 (no one approves their own work): only the session's role decides, never a form field. An admin's file is
    // saved like an admin upload (POST /api/admin/uploads): published at once and, for an exam, processed. Everyone
    // else's waits as PENDING for an admin's review. The /submit page already sends admins to the admin upload pages;
    // this branch covers a direct post.
    if (user.role === "ADMIN") {
      const record = await saveUpload(input);
      if (record.category === "EXAM") await processExamFile(record.id);
      return see(reply, `/courses/${encodeURIComponent(record.courseId)}/${record.category === "EXAM" ? "exams" : "materials"}`);
    }
    await saveSubmission(user.id, input);
    return see(reply, "/my-submissions?submitted=1");
  } catch (error) {
    if (error instanceof UploadError) {
      // Storage and record failures are already logged with their cause by the upload service.
      if (error.status < 500) logError("submission_refused", { ...context, reason: error.reason });
      const detected = error.reason === "type_required" ? await detectTypeOfRefusedUpload(form) : undefined;
      return backToForm(reply, error.reason, courseId, category, error.status, detected);
    }
    logError("submission_failed", { ...context, errorType: error instanceof Error ? error.name : "Unknown" }, error);
    return backToForm(reply, "submission_failed", courseId, category, 500);
  }
}

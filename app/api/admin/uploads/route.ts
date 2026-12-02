import { getAdminUser } from "@/lib/auth";
import { logError } from "@/lib/logger";
import { processExamFile } from "@/lib/exam-processing";
import { processingReason } from "@/lib/exam-processing-reasons";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/upload-rules";
import { detectTypeOfRefusedUpload, parseUploadForm, saveUpload, UploadError } from "@/lib/uploads";

export const runtime = "nodejs";

// Room for the text fields and multipart boundaries around the file itself.
const FORM_OVERHEAD_BYTES = 1024 * 1024;

const failure = (reason: string, error: string, status: number, extra: Record<string, unknown> = {}) => Response.json({ reason, error, ...extra }, { status });

export async function POST(request: Request) {
  if (!(await getAdminUser("POST /api/admin/uploads"))) return failure("forbidden", "Only an admin can upload files.", 403);
  if (Number(request.headers.get("content-length")) > MAX_UPLOAD_BYTES + FORM_OVERHEAD_BYTES) {
    logError("upload_rejected", { reason: "file_too_large" });
    return failure("file_too_large", `The file is larger than ${MAX_UPLOAD_LABEL}.`, 413);
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    logError("upload_rejected", { reason: "invalid_form" });
    return failure("invalid_form", "The upload could not be read. Please try again.", 400);
  }
  const courseId = form.get("courseId");
  const category = form.get("category");
  const context = { courseId: typeof courseId === "string" ? courseId.slice(0, 100) : undefined, resourceCategory: category === "EXAM" || category === "MATERIAL" ? category : undefined };
  try {
    const { file, ...fields } = parseUploadForm(form);
    const record = await saveUpload({ ...fields, fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    // Task 2 (C3, QA 5.1): an exam is processed before this answer, so the form can say how many questions it gave, or
    // why it gave none, instead of only "Uploaded". The reason is a fixed code and its fixed message, never file content.
    let processing: { ok: true; questionCount: number } | { ok: false; reason: string; message: string } | undefined;
    if (record.category === "EXAM") {
      const run = await processExamFile(record.id);
      processing = run.ok ? { ok: true, questionCount: run.questionCount } : { ok: false, reason: run.reason, message: processingReason(run.reason) };
    }
    return Response.json({ file: { id: record.id, title: record.title, category: record.category, courseId: record.courseId, url: `/files/${encodeURIComponent(record.id)}` }, ...(processing && { processing }) }, { status: 201 });
  } catch (error) {
    if (error instanceof UploadError) {
      // Storage and record failures are already logged with their cause by the upload service.
      if (error.status < 500) logError("upload_rejected", { ...context, reason: error.reason });
      // An exam without its type: the form pre-selects the detected type for the admin to confirm (nothing was saved).
      if (error.reason === "type_required") return failure(error.reason, error.message, error.status, { detected: await detectTypeOfRefusedUpload(form) });
      return failure(error.reason, error.message, error.status);
    }
    logError("upload_failed", { ...context, errorType: error instanceof Error ? error.name : "Unknown" }, error);
    return failure("upload_failed", "The upload failed. Please try again.", 500);
  }
}

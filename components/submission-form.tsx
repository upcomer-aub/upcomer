"use client";

import { useState, type FormEvent } from "react";
import { FileMetadataFields } from "@/components/file-metadata-fields";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/upload-rules";
import type { UploadCourseOption } from "@/lib/uploads";

type Category = "EXAM" | "MATERIAL";

const ACTION = "/api/submissions";
const NOT_SENT = "The file could not be sent. Check your connection and try again.";

// A plain multipart form posted to /api/submissions, so it works without JavaScript: a refusal then comes back as a page
// with the reason (`initialError`), keeping only the course and category. With JavaScript (fix list U7) the same form data
// is sent with fetch and the route answers JSON, so a refusal never leaves the page: every field, the chosen file included,
// keeps what was typed, and the reason shows in the form. The Type field follows the category and an oversized file is
// caught before it is sent. The server checks every rule again. Only one message shows at a time, and none while sending.
export function SubmissionForm({ courses, terms, initialCourseId = "", initialCategory = "EXAM", initialError = "" }: {
  courses: UploadCourseOption[]; terms: { id: string; name: string }[]; initialCourseId?: string; initialCategory?: Category; initialError?: string;
}) {
  const [category, setCategory] = useState<Category>(initialCategory);
  const [error, setError] = useState(initialError);
  const [sending, setSending] = useState(false);

  if (!courses.length) return <p className="card muted">No courses exist yet, so there is nothing to submit to.</p>;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const file = data.get("file");
    if (file instanceof File && file.size > MAX_UPLOAD_BYTES) {
      setError(`The file is larger than ${MAX_UPLOAD_LABEL}.`);
      return;
    }
    setError("");
    setSending(true);
    try {
      const response = await fetch(ACTION, { method: "POST", body: data, headers: { Accept: "application/json" } });
      const result = await response.json() as { ok?: boolean; location?: string; message?: string };
      if (result.location) {
        window.location.assign(result.location);
        return;
      }
      setError(result.message || NOT_SENT);
    } catch {
      setError(NOT_SENT);
    }
    setSending(false);
  }

  return <form className="card form" action={ACTION} method="post" encType="multipart/form-data" onSubmit={submit}>
    {error && !sending && <p className="notice error" role="alert">{error}</p>}
    <fieldset className="checkbox-list">
      <legend>What are you submitting?</legend>
      <label><input type="radio" name="category" value="EXAM" defaultChecked={category === "EXAM"} onChange={() => setCategory("EXAM")} /> A past exam</label>
      <label><input type="radio" name="category" value="MATERIAL" defaultChecked={category === "MATERIAL"} onChange={() => setCategory("MATERIAL")} /> Course material</label>
    </fieldset>
    {/* The same course, professor, year, term, type, and topic fields and rules as the admin upload (US-72). */}
    <FileMetadataFields category={category} courses={courses} terms={terms} file={{ courseId: initialCourseId }} />
    <label>Title
      <input name="title" required maxLength={150} placeholder={category === "EXAM" ? "Final Exam 2025" : "Network Models Lecture"} />
    </label>
    <label>File
      <input name="file" type="file" required accept=".pdf,application/pdf" />
      <span className="muted">PDF only, up to {MAX_UPLOAD_LABEL}.</span>
    </label>
    <button className="button" type="submit" disabled={sending}>{sending ? "Submitting…" : "Submit for review"}</button>
  </form>;
}

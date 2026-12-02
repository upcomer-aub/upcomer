"use client";

import Link from "next/link";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { FileMetadataFields } from "@/components/file-metadata-fields";
import { detectExamType, type DetectedExamType } from "@/lib/exam-type-detection";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL, UPLOAD_ACCEPT, UPLOAD_TYPES_LABEL } from "@/lib/upload-rules";
import type { UploadCourseOption } from "@/lib/uploads";

type Uploaded = { id: string; title: string; courseId: string; url: string };
type Status = { state: "idle" | "sending" } | { state: "error"; message: string } | { state: "done"; file: Uploaded };

export function UploadForm({ category, courses, terms, initialCourseId = "" }: {
  category: "EXAM" | "MATERIAL"; courses: UploadCourseOption[]; terms: { id: string; name: string }[]; initialCourseId?: string;
}) {
  const [status, setStatus] = useState<Status>({ state: "idle" });
  // The exam type: pre-selected from the chosen file's name (or, after a refusal, from its first pages) until the admin
  // chooses one; the server never saves a guess, so a blank type comes back with the detected one to confirm.
  const [examType, setExamType] = useState("");
  const [chosen, setChosen] = useState(false);
  const [detected, setDetected] = useState<DetectedExamType | null>(null);
  const isExam = category === "EXAM";
  const suggest = (found: DetectedExamType | null) => {
    setDetected(found);
    if (found && !chosen) setExamType(found.type);
  };
  const fileChosen = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (isExam && file) suggest(detectExamType(file.name));
  };
  const noun = isExam ? "exam" : "material";

  if (!courses.length) return <p className="card muted">No courses exist yet. Add a course to the catalog before uploading.</p>;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    if (file instanceof File && file.size > MAX_UPLOAD_BYTES) {
      setStatus({ state: "error", message: `The file is larger than ${MAX_UPLOAD_LABEL}.` });
      return;
    }
    setStatus({ state: "sending" });
    try {
      const response = await fetch("/api/admin/uploads", { method: "POST", body: data });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.file) {
        if (body?.reason === "type_required" && body.detected) {
          suggest(body.detected);
          setStatus({ state: "error", message: "Check the detected exam type and upload again." });
          return;
        }
        setStatus({ state: "error", message: body?.error ?? "The upload failed. Please try again." });
        return;
      }
      form.reset();
      setExamType("");
      setChosen(false);
      setDetected(null);
      setStatus({ state: "done", file: body.file });
    } catch {
      setStatus({ state: "error", message: "The upload failed. Check your connection and try again." });
    }
  }

  return <form className="card form" onSubmit={submit}>
    <input type="hidden" name="category" value={category} />
    {/* The same course, professor, year, term, type, and topic fields as the admin edit page (US-72). */}
    <FileMetadataFields category={category} courses={courses} terms={terms} file={{ courseId: initialCourseId }}
      examType={{ value: examType, onChange: value => { setExamType(value); setChosen(value !== ""); }, detected }} />
    <label>Title
      <input name="title" required maxLength={150} placeholder={isExam ? "Final Exam 2025" : "Network Models Lecture"} />
    </label>
    <label>File
      <input name="file" type="file" required accept={UPLOAD_ACCEPT} onChange={fileChosen} />
      <span className="muted">{UPLOAD_TYPES_LABEL}, up to {MAX_UPLOAD_LABEL}.</span>
    </label>
    <button className="button" type="submit" disabled={status.state === "sending"}>{status.state === "sending" ? "Uploading…" : `Upload ${noun}`}</button>
    {status.state === "error" && <p className="form-error" role="alert">{status.message}</p>}
    {status.state === "done" && <p className="form-success" role="status">
      Uploaded “{status.file.title}”. <a href={status.file.url} target="_blank" rel="noopener noreferrer">Open Original File</a> · <Link href={`/courses/${status.file.courseId}/${isExam ? "exams" : "materials"}`}>View course {noun}s</Link>
    </p>}
    {status.state === "done" && isExam && <p><Link href="/admin/processing">Check exam processing status</Link></p>}
  </form>;
}

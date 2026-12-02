"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { FileMetadataFields } from "@/components/file-metadata-fields";
import { CONFIRM_DETECTED_TYPE, detectExamType, type DetectedExamType } from "@/lib/exam-type-detection";
import type { OfferedExamType } from "@/lib/file-metadata-rules";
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
// The exam type is pre-selected from the chosen file's name until the student chooses one. An exam sent without a type is
// refused with the type detected from its name or first pages, pre-selected here to confirm (`initialDetected` without
// JavaScript); a guess is never saved. `initialExamType`: a type given by the course's "Share an exam" link (the exam chosen
// there), pre-selected as chosen, without a "Detected" note. Nothing else pre-selects a type.
export function SubmissionForm({ courses, terms, initialCourseId = "", initialCategory = "EXAM", initialError = "", initialDetected = null, initialExamType }: {
  courses: UploadCourseOption[]; terms: { id: string; name: string }[]; initialCourseId?: string; initialCategory?: Category; initialError?: string;
  initialDetected?: DetectedExamType | null; initialExamType?: OfferedExamType;
}) {
  const [category, setCategory] = useState<Category>(initialCategory);
  const [error, setError] = useState(initialError);
  const [sending, setSending] = useState(false);
  const [examType, setExamType] = useState<string>(initialDetected?.type ?? initialExamType ?? "");
  const [chosen, setChosen] = useState(!initialDetected && Boolean(initialExamType));
  const [detected, setDetected] = useState<DetectedExamType | null>(initialDetected);
  const suggest = (found: DetectedExamType | null) => {
    setDetected(found);
    if (found && !chosen) setExamType(found.type);
  };
  const fileChosen = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) suggest(detectExamType(file.name));
  };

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
      const result = await response.json() as { ok?: boolean; location?: string; message?: string; reason?: string; detected?: DetectedExamType | null };
      if (result.location) {
        window.location.assign(result.location);
        return;
      }
      if (result.reason === "type_required" && result.detected) {
        suggest(result.detected);
        setError(CONFIRM_DETECTED_TYPE);
      } else setError(result.message || NOT_SENT);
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
    <FileMetadataFields category={category} courses={courses} terms={terms} file={{ courseId: initialCourseId }}
      examType={{ value: examType, onChange: value => { setExamType(value); setChosen(value !== ""); }, detected }} />
    <label>Title
      <input name="title" required maxLength={150} placeholder={category === "EXAM" ? "Final Exam 2025" : "Network Models Lecture"} />
    </label>
    <label>File
      <input name="file" type="file" required accept=".pdf,application/pdf" onChange={fileChosen} />
      <span className="muted">PDF only, up to {MAX_UPLOAD_LABEL}.</span>
    </label>
    <button className="button" type="submit" disabled={sending}>{sending ? "Submitting…" : "Submit for review"}</button>
  </form>;
}

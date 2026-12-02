"use client";

import { useState } from "react";
import { EXAM_TYPES, isOfferedExamType, MAX_TOPIC_LENGTH } from "@/lib/file-metadata-rules";
import type { UploadCourseOption } from "@/lib/uploads";

type Option = { id: string; name: string };
export type FileMetadataValues = { courseId?: string; professorId?: string | null; termId?: string | null; year?: number | null; topic?: string | null; examType?: string | null };

// The metadata fields shared by the upload form and the admin edit form. The server checks every rule again.
// An exam paper needs its exam type. The edit form lets the browser require it (`typeRequiredInBrowser`); the upload forms
// don't, so a blank type reaches the server, which detects the type from the PDF and asks the uploader to confirm it.
// An older paper typed Quiz or Other opens with no type chosen, so the admin picks one of the four.
export function FileMetadataFields({ category, courses, terms, file = {}, typeRequiredInBrowser = false }: {
  category: "EXAM" | "MATERIAL"; courses: UploadCourseOption[]; terms: Option[]; file?: FileMetadataValues; typeRequiredInBrowser?: boolean;
}) {
  const [courseId, setCourseId] = useState(courses.some(course => course.id === file.courseId) ? file.courseId! : "");
  // Only the chosen course's professors are offered, and changing the course clears the professor.
  const professors = courses.find(course => course.id === courseId)?.professors ?? [];
  const professorId = courseId === file.courseId ? file.professorId ?? "" : "";

  return <>
    <label>Course
      <select name="courseId" required value={courseId} onChange={event => setCourseId(event.target.value)}>
        <option value="">Choose a course</option>
        {courses.map(course => <option key={course.id} value={course.id}>{course.code} — {course.name}</option>)}
      </select>
    </label>
    <label>Professor (optional)
      <select name="professorId" defaultValue={professorId} key={courseId}>
        <option value="">Not specified</option>
        {professors.map(professor => <option key={professor.id} value={professor.id}>{professor.name}</option>)}
      </select>
    </label>
    <label>Year (optional)
      <input name="year" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="e.g. 2024" defaultValue={file.year ?? ""} />
    </label>
    <label>Term (optional)
      <select name="termId" defaultValue={file.termId ?? ""}>
        <option value="">Not specified</option>
        {terms.map(term => <option key={term.id} value={term.id}>{term.name}</option>)}
      </select>
    </label>
    {category === "EXAM" && <label>Exam type
      <select name="examType" defaultValue={isOfferedExamType(file.examType) ? file.examType : ""} required={typeRequiredInBrowser} aria-required="true">
        <option value="">Choose the exam type</option>
        {EXAM_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
      </select>
    </label>}
    <label>Topic (optional)
      <input name="topic" maxLength={MAX_TOPIC_LENGTH} defaultValue={file.topic ?? ""} />
    </label>
  </>;
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { createMockExamAction, type MockExamFormState } from "@/app/courses/[courseId]/mock-exams/actions";
import {
  DIFFICULTY_HELP, DIFFICULTY_LABELS, formLengthBounds, MOCK_EXAM_DIFFICULTIES, MOCK_EXAM_MAX_LENGTH, MOCK_EXAM_MIN_LENGTH,
  mockExamMessage, type MockExamOptions,
} from "@/lib/mock-exam-rules";
import type { ExamChoice } from "@/lib/exam-type-choice";
import { examChoiceLabel } from "@/lib/file-metadata-rules";
import { MINUTES_PER_QUESTION, MOCK_EXAM_TIME_LIMITS, suggestedTimeLimit, timeLimitLabel } from "@/lib/mock-exam-timing";

// The settings of a mock exam (US-45): topics, length, difficulty, and whether to mix in the student's generated practice
// questions (US-44). A plain POST to a server action, so it works without JavaScript; the server checks every setting
// again. The typed settings come back in the state after a refusal (the same pattern as the profile form), so the form
// keeps them. The time limit (US-48) is off unless chosen; the suggestion under it follows the length as it is typed and
// never selects anything.
// The exam type (Exam 1, Exam 2, Midterm or Final) is the first field when the course's papers have types: the page's
// address chose it (?exam=final), and changing it reloads the page for that type, so the topic counts follow it. Without
// JavaScript the chosen type is still sent, and the server checks it.
export function MockExamForm({ courseId, options, examTypes = [], examType }: {
  courseId: string; options: MockExamOptions; examTypes?: ExamChoice[]; examType?: ExamChoice["type"];
}) {
  const [state, formAction, pending] = useActionState(createMockExamAction, { status: "idle" } as MockExamFormState);
  const router = useRouter();
  const values = state.values;
  const chosen = new Set(values?.topics ?? []);
  // key: a refused attempt re-renders the fields with what was chosen, even after React resets the form.
  const attempt = values ? JSON.stringify(values) : "new";
  const [typedLength, setTypedLength] = useState<string | null>(null);
  // Fix list U4: the default and the most follow what this course has.
  const bounds = formLengthBounds(options);
  const length = Number(typedLength ?? values?.length ?? bounds.defaultLength);
  const suggestion = Number.isInteger(length) && length >= MOCK_EXAM_MIN_LENGTH && length <= MOCK_EXAM_MAX_LENGTH
    ? `Suggested for ${length} questions: ${timeLimitLabel(suggestedTimeLimit(length))} (about ${MINUTES_PER_QUESTION} minutes a question). `
    : "";
  return <form className="card form" action={formAction}>
    <input type="hidden" name="courseId" value={courseId} />
    {state.status === "error" && <p className="notice error" role="alert">{mockExamMessage(state.error ?? "unexpected", state.available)}</p>}
    {examTypes.length > 0 && <label className="field" key={`exam-type-${attempt}`}><span>Exam</span>
      <select name="examType" defaultValue={values?.examType ?? examType ?? ""} required onChange={event => {
        const slug = examTypes.find(item => item.type === event.target.value)?.slug;
        if (slug) router.push(`/courses/${encodeURIComponent(courseId)}/mock-exams?exam=${slug}`);
      }}>
        {!examType && <option value="">Choose the exam</option>}
        {examTypes.map(item => <option key={item.type} value={item.type}>{examChoiceLabel(item)}</option>)}
      </select>
      <span className="muted">The questions come only from previous papers of this exam.</span>
    </label>}
    {options.topics.length > 0 && <fieldset className="checkbox-list" key={`topics-${attempt}`}>
      <legend>Topics</legend>
      <p className="muted">Leave all unticked to use every topic. More questions come from the topics you rated weaker and the topics that come up most in past papers.</p>
      {options.topics.map(topic => <label key={topic.key}>
        <input type="checkbox" name="topic" value={topic.key} defaultChecked={chosen.has(topic.key)} /> {topic.label} ({topic.count} {topic.count === 1 ? "question" : "questions"})
      </label>)}
    </fieldset>}
    <label className="field" key={`length-${attempt}`}><span>Number of questions</span>
      <input type="number" name="length" inputMode="numeric" min={MOCK_EXAM_MIN_LENGTH} max={bounds.max} defaultValue={values?.length ?? String(bounds.defaultLength)} required
        onChange={event => setTypedLength(event.target.value)} />
      <span className="muted">{MOCK_EXAM_MIN_LENGTH} to {bounds.max}. This course has {options.total} {options.total === 1 ? "question" : "questions"} from past papers.</span>
    </label>
    <label className="field" key={`difficulty-${attempt}`}><span>Difficulty</span>
      <select name="difficulty" defaultValue={values?.difficulty ?? "MIXED"}>
        {MOCK_EXAM_DIFFICULTIES.map(item => <option key={item} value={item}>{DIFFICULTY_LABELS[item]}</option>)}
      </select>
      <span className="muted">{DIFFICULTY_HELP}</span>
    </label>
    <label className="field" key={`time-${attempt}`}><span>Time limit</span>
      <select name="timeLimit" defaultValue={values?.timeLimit ?? ""}>
        <option value="">No time limit</option>
        {MOCK_EXAM_TIME_LIMITS.map(minutes => <option key={minutes} value={minutes}>{timeLimitLabel(minutes)}</option>)}
      </select>
      <span className="muted" data-testid="time-limit-hint">{suggestion}With a time limit, the exam opens on a start page: the timer starts when you press Start, keeps running if you leave, and submits your answers when it ends.</span>
    </label>
    {options.generated > 0
      ? <div className="checkbox-list" key={`generated-${attempt}`}>
        <label><input type="checkbox" name="includeGenerated" defaultChecked={values?.includeGenerated ?? false} /> Include my generated practice questions ({options.generated} available)</label>
        <p className="muted">Up to half of the exam. Only generated questions of the chosen topics and difficulty are used; the rest come from past papers.</p>
      </div>
      : <p className="muted">You have no generated practice questions for this course. <Link href={`/courses/${courseId}/practice/generated`}>Generate some</Link> to mix them into a mock exam.</p>}
    <button className="button button-lg" type="submit" disabled={pending}>{pending ? <><span className="spinner" aria-hidden="true" />Generating…</> : "Generate mock exam"}</button>
  </form>;
}

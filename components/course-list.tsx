import Link from "next/link";
import { Icon } from "@/components/icons";
import type { getCatalogCourses } from "@/lib/catalog";

const TONES = ["green", "blue", "purple", "orange", "teal", "indigo", "pink"] as const;

// A stable color per course code, so a course keeps its badge color everywhere.
export function courseTone(code: string) {
  let hash = 0;
  for (const char of code) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return TONES[hash % TONES.length];
}

// The letters at the start of a code ("EECE350" -> "EE"), or its first two characters.
export function courseInitials(code: string) {
  const letters = code.match(/^[A-Za-z]+/)?.[0] ?? code;
  return letters.slice(0, 2).toUpperCase();
}

type Courses = Awaited<ReturnType<typeof getCatalogCourses>>;
// Task 2 (C8): an optional action per course (My Courses offers "Remove"); the catalog passes none.
export function CourseList({ courses, emptyMessage, action }: { courses: Courses; emptyMessage: string; action?: (course: Courses[number]) => React.ReactNode }) {
  if (!courses.length) return <p className="card muted">{emptyMessage}</p>;
  return <div className="list">{courses.map(course => <article className="card course-card" data-tone={courseTone(course.code)} key={course.id}>
    <div className="course-card-top">
      <span className="course-badge" aria-hidden="true">{courseInitials(course.code)}</span>
      <span className="eyebrow">{course.code}</span>
    </div>
    <h3>{course.name}</h3>
    <div className="chips">
      <p className="chip"><Icon name="building" size={14} />{course.faculty.name}</p>
      {course.professors.length > 0 && <p className="chip"><Icon name="user" size={14} />{course.professors.map(item => item.professor.name).join(", ")}</p>}
    </div>
    <Link className="button button-arrow" href={`/courses/${course.id}`}>Open Course</Link>
    {action?.(course)}
  </article>)}</div>;
}

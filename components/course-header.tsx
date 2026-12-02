import { Icon } from "@/components/icons";
import type { getCourseById } from "@/lib/courses";

type Course = NonNullable<Awaited<ReturnType<typeof getCourseById>>>;
// The course page's hero: code, name, faculty and professors, with the page's main actions below.
export function CourseHeader({ course, children }: { course: Course; children?: React.ReactNode }) {
  return <header className="hero course-hero">
    <span className="eyebrow">{course.code}</span>
    <h1>{course.name}</h1>
    <ul className="hero-stats" aria-label="Course details">
      <li><Icon name="building" size={16} />{course.faculty.name}</li>
      {course.professors.length > 0 && <li><Icon name="user" size={16} />{course.professors.map(item => item.professor.name).join(", ")}</li>}
    </ul>
    {children && <div className="hero-actions">{children}</div>}
  </header>;
}

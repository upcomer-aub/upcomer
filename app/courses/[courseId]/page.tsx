import Link from "next/link";
import { notFound } from "next/navigation";
import { CourseHeader } from "@/components/course-header";
import { ExamTypeChoice } from "@/components/exam-type-choice";
import { Icon, type IconName } from "@/components/icons";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { ShareFileLinks } from "@/components/share-file-links";
import { SourceLabel } from "@/components/source-label";
import { getCurrentUser } from "@/lib/auth";
import { getCourseById } from "@/lib/courses";
import { examQuery, getExamTypeChoices, resolveExamChoice } from "@/lib/exam-type-choice";
import { isInMyCourses } from "@/lib/my-courses";
import { addCourseAction, removeCourseAction } from "@/lib/my-courses-actions";

type Tone = "green" | "orange" | "blue" | "teal" | "purple" | "indigo" | "pink";

// One study tool on the course dashboard: a colored icon, a title, a line on what it does and one action.
function Feature({ tone, icon, title, level = 3, text, href, action, wide }: {
  tone: Tone; icon: IconName; title: string; level?: 2 | 3; text: string; href: string; action: string; wide?: boolean;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  return <section className={`card feature${wide ? " feature-wide" : ""}`} data-tone={tone}>
    <span className="feature-icon" aria-hidden="true"><Icon name={icon} size={22} /></span>
    <Heading>{title}</Heading>
    <p className="muted">{text}</p>
    <Link className="button button-arrow" href={href}>{action}</Link>
  </section>;
}

export default async function CoursePage({ params, searchParams }: {
  params: Promise<{ courseId: string }>; searchParams?: Promise<{ added?: string; removed?: string; exam?: string }>;
}) {
  const { courseId } = await params;
  const { added, removed, exam } = (await searchParams) ?? {};
  const [course, user] = await Promise.all([getCourseById(courseId), getCurrentUser()]);
  if (!course) notFound();
  const base = `/courses/${course.id}`;
  // Task 2 (C6): a course already in My Courses says so, instead of offering an "Add" that would do nothing.
  // "Which exam are you studying for?" comes first: the chosen type goes with the Upcomer Exam, Mock Exams and
  // "Share an exam" links.
  const [inMyCourses, choices] = await Promise.all([user ? isInMyCourses(user.id, course.id) : false, getExamTypeChoices(course.id)]);
  const choice = resolveExamChoice(choices, exam);
  const query = examQuery(choice);
  const withExam = (path: string) => (query ? `${path}?${query}` : path);
  return <><CourseHeader course={course}>
      {inMyCourses
        ? <><span role="status"><Link className="button button-secondary" href="/my-courses"><span aria-hidden="true">✓</span> In My Courses · Open My Courses</Link></span>
          {/* Task 2 (C8, US-07): no dead end; adding the course again undoes this, so there is no confirmation. */}
          <form action={removeCourseAction}>
            <input type="hidden" name="courseId" value={course.id} />
            <input type="hidden" name="from" value="course" />
            <PendingSubmitButton className="button button-secondary" label="Remove" ariaLabel={`Remove ${course.code} from My Courses`}
              pendingLabel="Removing…" pendingAriaLabel={`Removing ${course.code} from My Courses`} />
          </form></>
        : <form action={addCourseAction}>
          <input type="hidden" name="courseId" value={course.id} />
          <button className="button" type="submit"><Icon name="plus" size={16} />Add to My Courses</button>
        </form>}
      <Link className="button button-secondary" href={`${base}/topics`}><Icon name="compass" size={16} />See your topics</Link>
    </CourseHeader>
    {added && <p className="notice" role="status">{added === "already" ? "Already in My Courses." : "Added to My Courses."} <Link href="/my-courses">Open My Courses</Link></p>}
    {removed && !added && <p className="notice" role="status">Removed {course.code} from My Courses.</p>}
    {choices.length > 0 && <ExamTypeChoice choices={choices} current={choice.mode === "type" ? choice.choice.type : undefined}
      invalid={choice.mode === "choose" && choice.invalid} href={item => `${base}?exam=${item.slug}`} />}

    {/* Question practice, weak-topic practice and the Question Bank have no card here: they repeat the Upcomer Exam's
        questions. Their pages are hidden, not removed: they still open by URL. */}
    <div className="section-head"><h2>Practise</h2><p className="muted">Turn past papers into study sessions.</p></div>
    <div className="feature-grid">
      <Feature tone="purple" icon="timer" level={2} title="Mock Exams" text="Generate a practice exam by topic, length, and difficulty." href={withExam(`${base}/mock-exams`)} action="Generate a Mock Exam" />
    </div>

    <div className="section-head"><h2>Course Resources</h2><p className="muted">Original files shared for this course.</p></div>
    <div className="feature-grid">
      <Feature tone="blue" icon="file" level={2} title="Previous Exams" text="Browse exams from earlier terms." href={`${base}/exams`} action="Browse Previous Exams" />
      <Feature tone="teal" icon="book" level={2} title="Course Materials" text="Find notes, slides, and readings." href={`${base}/materials`} action="Browse Course Materials" />
    </div>
    {/* Task 2 (C1): share or upload a file for this course without leaving it; an exam carries the exam chosen above. */}
    <ShareFileLinks viewer={user} courseId={course.id} categories={["EXAM", "MATERIAL"]} examType={choice.mode === "type" ? choice.choice.type : undefined} />

    {/* US-42: exam statistics and student advice sit in separate, labelled sections. */}
    <section aria-labelledby="exam-statistics" data-source="statistics">
      <div className="section-stack"><h2 id="exam-statistics">Exam statistics</h2><SourceLabel kind="statistics" /></div>
      <div className="feature-grid">
        <Feature tone="purple" icon="sparkle" title="Upcomer Exam" text="Every distinct question from previous exams once, the most likely first." href={withExam(`${base}/exam`)} action="Open Upcomer Exam" />
      </div>
    </section>

    <section aria-labelledby="student-advice" data-source="opinion">
      <div className="section-stack"><h2 id="student-advice">Advice from previous students</h2><SourceLabel kind="opinion" /></div>
      <div className="feature-grid">
        <Feature tone="pink" icon="chat" title="Advice" text="Tips from students who took this course." href={`${base}/advice`} action="Read Student Advice" wide />
      </div>
    </section></>;
}

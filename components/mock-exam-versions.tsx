import Link from "next/link";
import { createAlternativeMockExamAction } from "@/lib/mock-exam-version-actions";
import type { MockExamVersions, VersionCheck } from "@/lib/mock-exam-versions";
import { versionMessage } from "@/lib/mock-exam-version-rules";
import styles from "./mock-exam-versions.module.css";

// US-46: the versions of a mock exam (links, this one marked) and a plain POST form to make the next one. Shown on the
// exam page whether the exam is in progress or submitted. When the page's check says no version can be made (fix list L4),
// the button is disabled and the reason is written next to it (the message the refusal would give), linked to the button
// with aria-describedby; when the check could not tell (null), the button works as before and the action decides.
export function MockExamVersionsSection({ courseId, mockExamId, family, check }: { courseId: string; mockExamId: string; family: MockExamVersions; check?: VersionCheck | null }) {
  const blocked = check && !check.ok ? check : null;
  return <section className={styles.versions} aria-labelledby="versions-heading">
    <h2 id="versions-heading">Versions</h2>
    {family.versions.length > 1 && <ol className={styles.list}>{family.versions.map(item => <li key={item.id}>
      {item.id === mockExamId
        ? <strong aria-current="page">Version {item.version} (this one)</strong>
        : <Link href={`/courses/${courseId}/mock-exams/${item.id}`}>Version {item.version}</Link>}
      <span className="muted"> · {item.status === "SUBMITTED" ? "submitted" : "in progress"}</span>
    </li>)}</ol>}
    <p className="muted">An alternative version has the same topics, length and difficulty, with questions that are not in this exam or any of its earlier versions.</p>
    <form className="inline-form" action={createAlternativeMockExamAction}>
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="mockExamId" value={mockExamId} />
      <button className="button" type="submit" disabled={Boolean(blocked)} aria-describedby={blocked ? "version-unavailable" : undefined}>Make an alternative version</button>
    </form>
    {blocked && <p className="muted" id="version-unavailable">{versionMessage(blocked.error, blocked.available, blocked.length)}</p>}
  </section>;
}

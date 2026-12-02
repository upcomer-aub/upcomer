import { markQuestionAction } from "@/lib/question-progress-actions";
import { PendingSubmitButton } from "./pending-submit-button";
import styles from "./mark-done.module.css";

// Marks one question of the Upcomer Exam done, or undoes the mark (US-21). A plain POST to a server action; the student
// is always the session's. In the personal order (US-28), the student comes back to the personal order.
export function MarkDoneForm({ courseId, groupId, position, done, personal = false, exam }: { courseId: string; groupId: string; position: number; done: boolean; personal?: boolean; exam?: string }) {
  return <form className={styles.mark} action={markQuestionAction}>
    <input type="hidden" name="courseId" value={courseId} />
    <input type="hidden" name="groupId" value={groupId} />
    <input type="hidden" name="position" value={position} />
    <input type="hidden" name="choice" value={done ? "UNDO" : "DONE"} />
    {exam && <input type="hidden" name="exam" value={exam} />}
    {personal && <input type="hidden" name="order" value="personal" />}
    {done && <span className={styles.done}>✓ Done</span>}
    {/* Disabled and saying "Saving…" / "Undoing…" while the mark is being sent (fix list L2). */}
    <PendingSubmitButton className={done ? styles.undo : styles.button}
      label={done ? "Undo" : "Mark done"} ariaLabel={done ? `Undo done on question ${position}` : `Mark question ${position} done`}
      pendingLabel={done ? "Undoing…" : "Saving…"} pendingAriaLabel={done ? `Undoing done on question ${position}` : `Saving question ${position} as done`} />
  </form>;
}

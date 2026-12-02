import Link from "next/link";
import { HELPFUL, helpfulLabel, NOT_HELPFUL } from "@/lib/advice-vote-rules";
import { setAdviceHelpfulAction } from "@/lib/advice-vote-actions";
import type { HelpfulCount } from "@/lib/advice-votes";
import styles from "./advice-helpful.module.css";

export type HelpfulView = {
  courseId: string;
  counts: ReadonlyMap<string, HelpfulCount>;
  // The advice page's current query (search, filters, sort, page), so a vote comes back to the same view.
  returnTo: string;
  loggedIn: boolean;
};

// The helpful reaction of one piece of advice (US-40), like a social post: a "👍 Helpful" toggle button, pressed when the
// student has marked it, and the count next to it ("👍 12"). The button is a plain POST form that sets the mark or undoes
// it, so it works without JavaScript, and the page comes back to the same post (with JavaScript, KeepAdvicePosition keeps
// it in place). An author sees the count of their own advice but no button; a visitor sees the count and a link to log in.
// Only the count is ever shown, never who marked it.
// Screen readers get the count in words; the emoji are hidden from them.
export function AdviceHelpful({ adviceId, isMine, view }: { adviceId: string; isMine: boolean; view: HelpfulView }) {
  const { count, mine } = view.counts.get(adviceId) ?? { count: 0, mine: false };
  const shown = <><span className={styles.count} aria-hidden="true">👍 {count}</span><span className="sr-only">{helpfulLabel(count)}</span></>;
  if (!view.loggedIn) {
    const next = `/courses/${view.courseId}/advice${view.returnTo ? `?${view.returnTo}` : ""}`;
    return <p className={styles.row}>{shown} · <Link href={`/login?next=${encodeURIComponent(next)}`}>Log in to mark it helpful</Link></p>;
  }
  if (isMine) return <p className={styles.row}>{shown} · <span className="muted">Your advice</span></p>;
  return <form className={styles.row} action={setAdviceHelpfulAction} data-keep-position="">
    <input type="hidden" name="courseId" value={view.courseId} />
    <input type="hidden" name="adviceId" value={adviceId} />
    <input type="hidden" name="returnTo" value={view.returnTo} />
    <input type="hidden" name="helpful" value={mine ? NOT_HELPFUL : HELPFUL} />
    <button className={styles.reaction} type="submit" aria-pressed={mine}><span aria-hidden="true">👍</span> Helpful</button>
    {shown}
  </form>;
}

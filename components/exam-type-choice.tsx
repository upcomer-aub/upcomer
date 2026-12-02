import Link from "next/link";
import { examChoiceLabel, type ExamChoice } from "@/lib/exam-type-choice";
import styles from "./exam-type-choice.module.css";

// "Which exam are you studying for?" (plain links, so it works without JavaScript): one per exam type the course has
// papers for, with how many ("Final · 4 papers"). The chosen one is marked; `href` gives each link's address. On the
// Upcomer Exam it is also the switch between types. `invalid`: the address named an exam that isn't one of these.
export function ExamTypeChoice({ choices, current, href, invalid = false }: {
  choices: ExamChoice[]; current?: ExamChoice["type"]; href: (choice: ExamChoice) => string; invalid?: boolean;
}) {
  return <nav className={styles.choice} aria-labelledby="exam-choice-heading">
    <h2 id="exam-choice-heading">Which exam are you studying for?</h2>
    {invalid && <p className="notice" role="status">The exam in the address isn&apos;t valid, so it was ignored. Choose one below.</p>}
    <ul className={styles.options}>{choices.map(choice => <li key={choice.type}>
      <Link href={href(choice)} aria-current={choice.type === current ? "page" : undefined} data-exam-type={choice.slug}>{examChoiceLabel(choice)}</Link>
    </li>)}</ul>
  </nav>;
}

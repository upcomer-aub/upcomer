"use client";

import { useState } from "react";
import { MOCK_ANSWER_MAX_LENGTH } from "@/lib/mock-exam-rules";
import styles from "./mock-exam-sitting.module.css";

// From this many characters the counter is shown as a warning.
const WARN_FROM = MOCK_ANSWER_MAX_LENGTH - 500;

// One answer box of a mock exam, with a live "N / 5000 characters" count under it (fix list U2). The textarea is the
// same plain form field as before (same name, label and limit), so the form works without JavaScript; the count then
// shows the length when the page was made. The count is not a live region: a screen reader reads it as the box's
// description. It sits outside the label, so the box's name stays "Your answer to question N".
export function MockAnswerBox({ id, name, position, defaultValue, readOnly }: { id: string; name: string; position: number; defaultValue: string; readOnly: boolean }) {
  const [length, setLength] = useState(defaultValue.length);
  const countId = `${id}-count`;
  return <>
    <label className="field"><span>Your answer to question {position}</span>
      <textarea name={name} defaultValue={defaultValue} rows={6} maxLength={MOCK_ANSWER_MAX_LENGTH} readOnly={readOnly}
        aria-describedby={readOnly ? undefined : countId} onInput={event => setLength(event.currentTarget.value.length)} />
    </label>
    {!readOnly && <p className={length >= WARN_FROM ? styles.countWarning : "muted"} id={countId} data-testid="answer-count">{length} / {MOCK_ANSWER_MAX_LENGTH} characters</p>}
  </>;
}

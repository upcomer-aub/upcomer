import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Fix list L2 (US-21 / US-23): the Mark done, Undo and Send report buttons of the Upcomer Exam. While their form is being sent
// they are disabled and say so in words (visible text and accessible name), so a slow server never looks like nothing
// happened; otherwise, and without JavaScript, they are plain enabled submit buttons with their usual names.

const status = vi.hoisted(() => ({ pending: undefined as boolean | undefined }));
vi.mock("react-dom", async importOriginal => {
  const actual = await importOriginal<typeof import("react-dom")>();
  // Without an override, React's own hook is used: on the server (no JavaScript yet) a form is never pending.
  return { ...actual, useFormStatus: () => (status.pending === undefined ? actual.useFormStatus() : { ...actual.useFormStatus(), pending: status.pending }) };
});
vi.mock("@/lib/question-progress-actions", () => ({ markQuestionAction: vi.fn() }));
vi.mock("@/lib/question-report-actions", () => ({ reportQuestionAction: vi.fn() }));
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { MarkDoneForm } from "@/components/mark-done";
import { ReportQuestionForm } from "@/components/report-question";

const render = () => renderToStaticMarkup(<form action="/x" method="post">
  <PendingSubmitButton className="button" label="Send report" ariaLabel="Send report on question 4" pendingLabel="Sending…" pendingAriaLabel="Sending report on question 4" />
</form>);
const button = (html: string) => /<button[^>]*>[^<]*<\/button>/.exec(html)![0];

beforeEach(() => {
  status.pending = undefined;
});

describe("PendingSubmitButton (L2)", () => {
  it("is a plain enabled submit button on the server, so it works without JavaScript", () => {
    expect(render()).toContain('<button class="button" type="submit" aria-label="Send report on question 4">Send report</button>');
  });
  it("keeps its label while not sending", () => {
    status.pending = false;
    expect(button(render())).toBe('<button class="button" type="submit" aria-label="Send report on question 4">Send report</button>');
  });
  it("is disabled and says it is sending, in text and in its name, while the form is being sent", () => {
    status.pending = true;
    expect(button(render())).toBe('<button class="button" type="submit" disabled="" aria-label="Sending report on question 4">Sending…</button>');
  });
});

describe("the Upcomer Exam's buttons use it (L2)", () => {
  const mark = (done: boolean) => renderToStaticMarkup(<MarkDoneForm courseId="course-a" groupId="g1" position={3} done={done} />);
  const report = () => renderToStaticMarkup(<ReportQuestionForm courseId="course-a" groupId="g1" position={3} />);
  it("keep their names and labels when idle", () => {
    expect(button(mark(false))).toMatch(/type="submit" aria-label="Mark question 3 done">Mark done<\/button>$/);
    expect(button(mark(true))).toMatch(/type="submit" aria-label="Undo done on question 3">Undo<\/button>$/);
    expect(button(report())).toBe('<button class="button" type="submit" aria-label="Send report on question 3">Send report</button>');
  });
  it("say Saving…, Undoing… and Sending… while waiting, and are disabled", () => {
    status.pending = true;
    expect(button(mark(false))).toMatch(/type="submit" disabled="" aria-label="Saving question 3 as done">Saving…<\/button>$/);
    expect(button(mark(true))).toMatch(/type="submit" disabled="" aria-label="Undoing done on question 3">Undoing…<\/button>$/);
    expect(button(report())).toBe('<button class="button" type="submit" disabled="" aria-label="Sending report on question 3">Sending…</button>');
  });
});

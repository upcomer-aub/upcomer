"use client";

// The "Submit exam" button of a mock exam (fix list U5). With blank answers it first asks "You have N unanswered
// questions. Submit anyway?"; cancelling sends nothing, so the student can go back and answer them. It is the same plain
// submit button as before (name="intent" value="submit"), so without JavaScript the form submits as it always did.
export function unansweredMessage(count: number) {
  return `You have ${count} unanswered ${count === 1 ? "question" : "questions"}. Submit anyway?`;
}

export function MockSubmitButton() {
  return <button className="button" type="submit" name="intent" value="submit" onClick={event => {
    const form = event.currentTarget.form;
    if (!form) return;
    const blank = [...form.querySelectorAll<HTMLTextAreaElement>("textarea[name^='answer_']")].filter(box => !box.value.trim()).length;
    if (blank > 0 && !window.confirm(unansweredMessage(blank))) event.preventDefault();
  }}>Submit exam</button>;
}

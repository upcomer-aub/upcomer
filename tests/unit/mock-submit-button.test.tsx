import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MockSubmitButton, unansweredMessage } from "@/components/mock-submit-button";

// Fix list U5: the submit button asks first when answers are blank; its markup is the same plain submit as before.
describe("the mock exam submit button", () => {
  it("is still a plain submit button, so the form works without JavaScript", () => {
    expect(renderToStaticMarkup(<MockSubmitButton />)).toBe('<button class="button" type="submit" value="submit" name="intent">Submit exam</button>');
  });
  it("says how many questions are unanswered", () => {
    expect(unansweredMessage(1)).toBe("You have 1 unanswered question. Submit anyway?");
    expect(unansweredMessage(3)).toBe("You have 3 unanswered questions. Submit anyway?");
  });
});

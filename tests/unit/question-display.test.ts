import { describe, expect, it } from "vitest";
import { tidyQuestionText } from "@/lib/question-display";

describe("tidyQuestionText (display only)", () => {
  it("joins a capital letter split from its word", () => {
    expect(tidyQuestionText("Compute the L oans of the bank.")).toBe("Compute the Loans of the bank.");
    expect(tidyQuestionText("D efine latency.")).toBe("Define latency.");
    expect(tidyQuestionText("The T CP header")).toBe("The T CP header");
  });
  it("keeps a lone capital that is a label or a word", () => {
    for (const text of ["Part B answers the first.", "Choose option C carefully.", "Between C and D there is a link.", "B is larger than C.", "A cat sat.", "I think so.", "Router R sends a packet."]) {
      expect(tidyQuestionText(text)).toBe(text);
    }
  });
  it("removes spaces before punctuation, but not an ellipsis or a decimal", () => {
    expect(tidyQuestionText("What is 2 + 2 ?")).toBe("What is 2 + 2?");
    expect(tidyQuestionText("First , second ; third : done .")).toBe("First, second; third: done.");
    expect(tidyQuestionText("Wait ... then")).toBe("Wait ... then");
    expect(tidyQuestionText("x = .5 m")).toBe("x = .5 m");
  });
  it("puts each option on its own line when the first two options of one style are there", () => {
    expect(tidyQuestionText("Which layer? A) Physical B) Network C) Transport")).toBe("Which layer?\nA) Physical\nB) Network\nC) Transport");
    expect(tidyQuestionText("Pick one: (a) TCP (b) UDP")).toBe("Pick one:\n(a) TCP\n(b) UDP");
    expect(tidyQuestionText("Answer: a. yes b. no")).toBe("Answer:\na. yes\nb. no");
  });
  it("keeps options that already have their own lines, and line breaks", () => {
    expect(tidyQuestionText("Which layer?\nA) Physical\nB) Network")).toBe("Which layer?\nA) Physical\nB) Network");
    expect(tidyQuestionText("Part 1\n\nPart 2")).toBe("Part 1\n\nPart 2");
  });
  it("never splits a lone marker that isn't a list", () => {
    expect(tidyQuestionText("See figure a. It shows the path.")).toBe("See figure a. It shows the path.");
    expect(tidyQuestionText("Point B) is the start.")).toBe("Point B) is the start.");
  });
});

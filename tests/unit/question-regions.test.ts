import { describe, expect, it } from "vitest";
import { extractExamQuestionsWithRegions, isPageFurniture, questionsFromBlocks, questionsFromLines, readExamBlocks } from "@/lib/exam-extraction";
import { locateQuestions } from "@/lib/question-preview-backfill";
import { NEXT_BLOCK_GAP, pdfQuestionRegions, type LayoutBlock } from "@/lib/question-preview";
import { layoutPdf } from "@/tests/integration/fixtures/layout-pdf";

const box = (page: number, left: number, top: number, right: number, bottom: number) => ({ page, left, top, right, bottom });
const block = (id: string, text: string, bounds?: ReturnType<typeof box>, pageHeight = 792): LayoutBlock => ({ id, page: bounds?.page ?? 1, text, bounds, pageHeight });

describe("pdfQuestionRegions (every question with bounds, fix: no math-only filter)", () => {
  const blocks = [
    block("b1", "1. Define a socket.", box(1, 72, 100, 300, 112)),
    block("b2", "Give an example.", box(1, 90, 116, 280, 128)),
    block("b3", "2. What is the difference between TCP and UDP?", box(1, 72, 200, 420, 212)),
    block("b4", "Page 1 of 2", box(1, 280, 760, 340, 770)),
  ];
  it("gives plain text a region, down to just above the next question", () => {
    expect(pdfQuestionRegions(blocks, ["b1", "b2"], isPageFurniture)).toEqual([box(1, 72, 100, 300, 200 - NEXT_BLOCK_GAP)]);
  });
  it("runs the last question on a page down to just above the footer", () => {
    expect(pdfQuestionRegions(blocks, ["b3"], isPageFurniture)).toEqual([box(1, 72, 200, 420, 760 - NEXT_BLOCK_GAP)]);
  });
  it("runs to the page end when nothing is below, and never takes in the other column", () => {
    const twoColumns = [
      block("l1", "1) Left column question", box(1, 40, 100, 290, 112)),
      block("l2", "Next left line", box(1, 40, 300, 290, 312)),
      block("r1", "7) Right column question", box(1, 310, 500, 570, 512)),
    ];
    expect(pdfQuestionRegions(twoColumns, ["r1"])).toEqual([box(1, 310, 500, 570, 792)]);
    expect(pdfQuestionRegions(twoColumns, ["l1"])).toEqual([box(1, 40, 100, 290, 300 - NEXT_BLOCK_GAP)]);
  });
  it("gives a question that runs onto the next page one region per page, the second starting below the header", () => {
    const pages = [
      block("a", "3. A long question that", box(1, 72, 600, 500, 612)),
      block("h", "EECE 350 Final", box(2, 72, 30, 200, 40)),
      block("b", "continues here.", box(2, 72, 60, 300, 72)),
      block("c", "4. Next question", box(2, 72, 120, 300, 132)),
    ];
    expect(pdfQuestionRegions(pages, ["a", "b"])).toEqual([box(1, 72, 600, 500, 792), box(2, 72, 40 + NEXT_BLOCK_GAP, 300, 120 - NEXT_BLOCK_GAP)]);
  });
  it("never takes a footer or a bare page number in the margin as part of the question", () => {
    const withNumber = [block("q", "5. Last question", box(1, 72, 600, 300, 612)), block("n", "3", box(1, 180, 750, 186, 760))];
    expect(pdfQuestionRegions(withNumber, ["q", "n"])).toEqual([box(1, 72, 600, 300, 750 - NEXT_BLOCK_GAP)]);
    expect(pdfQuestionRegions(blocks, ["b3", "b4"], isPageFurniture)[0].bottom).toBe(760 - NEXT_BLOCK_GAP);
  });
  it("gives no region to lines without a position (a scanned page)", () => {
    expect(pdfQuestionRegions([block("s", "1. Scanned question")], ["s"])).toEqual([]);
  });
});

describe("pdfQuestionRegions column width (with the page width; trimQuestionRegions then cuts the sides to the ink)", () => {
  const wide = (id: string, text: string, bounds: ReturnType<typeof box>) => ({ ...block(id, text, bounds), pageWidth: 612 });
  it("spans the page width on a one-column page, so a figure wider than the question's lines is kept", () => {
    const page = [wide("q", "1. Short question.", box(1, 72, 100, 200, 112)), wide("n", "2. Next question", box(1, 72, 400, 300, 412))];
    expect(pdfQuestionRegions(page, ["q"])).toEqual([box(1, 0, 100, 612, 400 - NEXT_BLOCK_GAP)]);
  });
  it("stays in the question's half on a two-column page, and stops above the next line in that half only", () => {
    const page = [
      wide("l1", "1) Left question", box(1, 40, 100, 200, 112)),
      wide("l2", "2) Next left question", box(1, 36, 130, 290, 142)),
      wide("r1", "7) Right question", box(1, 320, 100, 480, 112)),
      wide("r2", "8) Next right question", box(1, 316, 300, 576, 312)),
    ];
    // The gutter runs from 290 (the longest left line) to 316 (where the right lines start).
    expect(pdfQuestionRegions(page, ["l1"])).toEqual([box(1, 0, 100, 303, 130 - NEXT_BLOCK_GAP)]);
    expect(pdfQuestionRegions(page, ["r1"])).toEqual([box(1, 303, 100, 612, 300 - NEXT_BLOCK_GAP)]);
  });
  it("splits at the gutter when the left column's lines run past the page's middle", () => {
    const page = [
      wide("l1", "1) Left question", box(1, 40, 100, 200, 112)),
      wide("l2", "a left line past the middle", box(1, 40, 130, 318, 142)),
      wide("r1", "7) Right question", box(1, 330, 100, 560, 112)),
    ];
    expect(pdfQuestionRegions(page, ["r1"])).toEqual([box(1, 324, 100, 612, 792)]);
  });
  it("gives a heading-wide question on a two-column page the whole width", () => {
    const page = [
      wide("w", "1. A question across both columns", box(1, 40, 60, 570, 72)),
      wide("l", "2) Left", box(1, 40, 100, 200, 112)),
      wide("r", "3) Right", box(1, 320, 100, 480, 112)),
    ];
    expect(pdfQuestionRegions(page, ["w"])).toEqual([box(1, 0, 60, 612, 100 - NEXT_BLOCK_GAP)]);
  });
});

describe("pdfQuestionRegions stops at the end of the question's content", () => {
  const q = block("q", "8. Prove the correctness of the algorithm.", box(1, 72, 600, 500, 612));
  it("stops above a solution heading on the same page", () => {
    const blocks = [q, block("s", "solution:", box(1, 72, 650, 130, 662)), block("a", "By induction on n.", box(1, 72, 670, 300, 682))];
    expect(pdfQuestionRegions(blocks, ["q", "s", "a"])).toEqual([box(1, 72, 600, 500, 650 - NEXT_BLOCK_GAP)]);
  });
  it("does not continue onto a page that starts with a solution or the next exercise", () => {
    for (const heading of ["solution:", "Solutions", "Exercise 5 (10 pts)", "Problem 3", "Answer key", "Appendix A", "Formula sheet"]) {
      const blocks = [q, block("h", heading, box(2, 72, 72, 200, 84)), block("x", "More text.", box(2, 72, 100, 300, 112))];
      expect(pdfQuestionRegions(blocks, ["q", "h", "x"]).map(region => region.page), heading).toEqual([1]);
    }
  });
  it("never takes a question's own words for a heading", () => {
    const blocks = [
      block("q", "8. Problem solving is a skill.", box(1, 72, 100, 400, 112)),
      block("a", "Answer the following questions:", box(1, 72, 120, 400, 132)),
      block("p", "Problem solving is hard when n is large.", box(1, 72, 140, 400, 152)),
      block("s", "Solution of the recurrence T(n) is required.", box(1, 72, 160, 400, 172)),
    ];
    expect(pdfQuestionRegions(blocks, ["q", "a", "p", "s"])).toEqual([box(1, 72, 100, 400, 792)]);
  });
  it("does not jump over a page, or continue onto a page that has other content above the question's line", () => {
    expect(pdfQuestionRegions([q, block("x", "continues", box(3, 72, 72, 200, 84))], ["q", "x"]).map(region => region.page)).toEqual([1]);
    const blocks = [q, block("o", "Other content", box(2, 72, 150, 300, 162)), block("x", "continues", box(2, 72, 300, 200, 312))];
    expect(pdfQuestionRegions(blocks, ["q", "x"]).map(region => region.page)).toEqual([1]);
  });
  it("goes past two pages only while the text clearly runs on", () => {
    const pages = (secondEnds: string, thirdStarts: string) => [
      q, block("b", "and then", box(2, 72, 72, 300, 84)), block("c", secondEnds, box(2, 72, 90, 300, 102)),
      block("d", thirdStarts, box(3, 72, 72, 300, 84)),
    ];
    const pagesOf = (blocks: LayoutBlock[]) => pdfQuestionRegions(blocks, ["q", "b", "c", "d"]).map(region => region.page);
    expect(pagesOf(pages("this ends the part.", "Another part starts."))).toEqual([1, 2]);
    expect(pagesOf(pages("this runs on to the", "Next page."))).toEqual([1, 2, 3]);
    expect(pagesOf(pages("this ends the part.", "continued in lower case."))).toEqual([1, 2, 3]);
  });
});

describe("questionsFromBlocks", () => {
  it("splits like questionsFromLines and keeps each question's block IDs", () => {
    const blocks = ["Instructions", "1. Answer all questions.", "Part A", "1. Define a socket.", "Page 1 of 2", "Give an example.", "2. Compare TCP and UDP."]
      .map((text, index) => block(`b${index + 1}`, text));
    const questions = questionsFromBlocks(blocks);
    expect(questions.map(question => question.text)).toEqual(questionsFromLines(blocks.map(item => item.text)));
    expect(questions).toEqual([
      { text: "1. Define a socket.\nGive an example.", blockIds: ["b4", "b6"] },
      { text: "2. Compare TCP and UDP.", blockIds: ["b7"] },
    ]);
  });
});

// Real PDFs (Helvetica, not embedded): the regions are measured on the rendered page.
describe("extractExamQuestionsWithRegions", () => {
  // Page coordinates in layoutPdf start at the bottom; regions start at the top of a 792-unit page.
  const fromTop = (y: number) => 792 - y;
  it("trims each region to its ink: no blank space and no page number below the last question", async () => {
    const pdf = layoutPdf([[
      { x: 72, y: 700, text: "1. Define a socket." },
      { x: 72, y: 600, text: "2. What is the difference between TCP and UDP?" },
      { x: 280, y: 40, text: "Page 1 of 1" },
    ]]);
    const [first, second] = await extractExamQuestionsWithRegions(pdf);
    expect(first.sourceRegions).toHaveLength(1);
    expect(second.sourceRegions).toHaveLength(1);
    // Text is about 11 units high: the trimmed regions hug it instead of running to the next line or the footer.
    expect(first.sourceRegions[0].bottom - first.sourceRegions[0].top).toBeLessThan(14);
    expect(second.sourceRegions[0].bottom).toBeLessThan(fromTop(600) + 5);
    expect(second.sourceRegions[0].bottom).toBeLessThan(fromTop(40) - 50);
  });
  it("keeps a figure drawn under a question, and leaves it out of the next question", async () => {
    const pdf = layoutPdf([[
      { x: 72, y: 700, text: "1. Use the figure below to compute the delay." },
      { x: 72, y: 400, text: "2. Define a socket." },
      { x: 72, y: 200, text: "3. Sketch the topology shown." },
    ]], [{ page: 1, x: 100, y: 500, width: 150, height: 120 }, { page: 1, x: 100, y: 60, width: 200, height: 100 }]);
    const [withFigure, plain, last] = await extractExamQuestionsWithRegions(pdf);
    expect(withFigure.sourceRegions[0].bottom).toBeGreaterThanOrEqual(fromTop(500) - 1);
    expect(withFigure.sourceRegions[0].bottom).toBeLessThan(fromTop(400) - 8);
    expect(plain.sourceRegions[0].bottom - plain.sourceRegions[0].top).toBeLessThan(14);
    // The last question on the page keeps the figure under it too.
    expect(last.sourceRegions[0].bottom).toBeGreaterThanOrEqual(fromTop(60) - 1);
    // ...all of it, though the figure is wider than the question's line.
    expect(last.sourceRegions[0].right).toBeGreaterThanOrEqual(300);
  });
  it("gives a question that runs onto the next page two regions", async () => {
    const pdf = layoutPdf([
      [{ x: 72, y: 700, text: "1. Define a socket." }, { x: 72, y: 100, text: "2. A question that starts at the bottom" }],
      [{ x: 72, y: 740, text: "and ends at the top of the next page." }, { x: 72, y: 600, text: "3. Compare TCP and UDP." }],
    ]);
    const questions = await extractExamQuestionsWithRegions(pdf);
    expect(questions[1].sourceRegions.map(region => region.page)).toEqual([1, 2]);
    expect(questions[1].sourceRegions[1].bottom).toBeLessThan(fromTop(600) - 8);
  });
  it("reads the same lines as readExamBlocks, with the page height", async () => {
    const blocks = await readExamBlocks(layoutPdf([[{ x: 72, y: 700, text: "1. Define a socket." }]]));
    expect(blocks[0]).toMatchObject({ page: 1, pageHeight: 792, pageWidth: 612, bounds: { page: 1 } });
  });
});

describe("locateQuestions (backfill matching)", () => {
  const blocks = [
    block("b1", "1. Define a socket."), block("b2", "Give an example."), block("b3", "2. Define a socket."),
    block("b4", "3. Explain the TCP three-way handshake in detail, including"), block("b5", "the SYN, SYN-ACK and ACK segments [5 marks]"),
    block("b6", "Page 1 of 1"),
  ];
  it("finds each question by its text, in order, so a repeated question gets its own lines", () => {
    const found = locateQuestions(blocks, [
      { id: "q1", text: "1. Define a socket.\nGive an example." }, { id: "q2", text: "2. Define  a socket." },
    ]);
    expect(Object.fromEntries(found)).toEqual({ q1: ["b1", "b2"], q2: ["b3"] });
  });
  it("finds a tidied text by its start and end", () => {
    const found = locateQuestions(blocks, [{ id: "q3", text: "3. Explain the TCP three-way handshake in detail, including the SYN, SYN-ACK and ACK segments" }]);
    expect(found.get("q3")).toEqual(["b4", "b5"]);
  });
  it("leaves a question that isn't in the PDF, or is too short to place, unmatched", () => {
    expect(locateQuestions(blocks, [{ id: "x", text: "What is a binary tree?" }, { id: "y", text: "1." }]).size).toBe(0);
  });
});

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
    expect(blocks[0]).toMatchObject({ page: 1, pageHeight: 792, bounds: { page: 1 } });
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

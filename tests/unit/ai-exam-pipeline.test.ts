import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsolidatedExamView } from "@/components/consolidated-exam";
import { requestAiExamBank, type AiExamPaper } from "@/lib/ai-exam-prompt";
import { fullQuestionText } from "@/lib/consolidated-exam";
import { isPageFurniture, readExamBlocks } from "@/lib/exam-extraction";
import { normalizeQuestionText } from "@/lib/question-grouping";
import { pdfQuestionRegions } from "@/lib/question-preview";
import { textPdf } from "@/tests/integration/fixtures/pdf";

const env: NodeJS.ProcessEnv = { NODE_ENV: "test", DEEPSEEK_API_KEY: "test-key", DEEPSEEK_MODEL: "test-model" };
const response = (rankedQuestions: unknown) => new Response(JSON.stringify({
  choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ rankedQuestions }) } }],
}));

const grouped = (rank: number, paperCount: number, ...occurrences: { paperId: string; blockIds: string[] }[]) => ({
  rank, paperCount, representativeOccurrence: 0, occurrences,
});

async function paper(id: string, year: number, bytes: Uint8Array): Promise<AiExamPaper> {
  return { id, year, source: "pdf", blocks: await readExamBlocks(bytes) };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("AI exam extraction and ranking", () => {
  it("extracts from two PDFs, counts each source paper once, and verifies rank ties against source metadata", async () => {
    const papers = await Promise.all([
      paper("old", 2020, textPdf([["1. Explain binary search.", "2. Explain binary search.", "3. Explain arrays."]])),
      paper("new", 2024, textPdf([["1. Describe binary search.", "2. Define a tree.", "Answer: Example."]])),
    ]);
    const old = (id: string) => ({ paperId: "old", blockIds: [id] });
    const newer = (id: string) => ({ paperId: "new", blockIds: [id] });
    const ranks = [grouped(1, 2, old("b1"), old("b2"), newer("b1")), grouped(2, 1, newer("b2")), grouped(3, 1, old("b3"))];
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => response(ranks));
    const result = await requestAiExamBank(papers, { env, fetcher });
    expect(result).toMatchObject({ ok: true, value: [
      { rank: 1, paperCount: 2, key: "explain binary search", occurrences: [{ text: "1. Explain binary search." }, { text: "2. Explain binary search." }, { text: "1. Describe binary search." }] },
      { rank: 2, paperCount: 1, key: "define a tree" }, { rank: 3, paperCount: 1, key: "explain arrays" },
    ] });
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body)).messages[1].content).toBe(JSON.stringify(papers));

    for (const [candidate, validationError] of [
      [[{ ...ranks[0], paperCount: 3 }, ...ranks.slice(1)], "invalid_paper_count"],
      [[ranks[0], { ...ranks[2], rank: 2 }, { ...ranks[1], rank: 3 }], "invalid_rank_order"],
      [[...ranks.slice(0, 2), grouped(3, 1, old("b1"))], "invalid_block"],
      [[...ranks.slice(0, 2), grouped(3, 1, old("invented-id"))], "invalid_block"],
      [[...ranks.slice(0, 2), grouped(3, 1, newer("b3"))], "excluded_block"],
    ] as const) {
      fetcher.mockResolvedValueOnce(response(candidate));
      expect(await requestAiExamBank(papers, { env, fetcher })).toEqual({ ok: false, error: "invalid_output", validationError });
    }
  });

  const quizFilename = readdirSync(process.cwd()).find(name => /quiz\s*2\s*spring\s*2020.*\.pdf$/iu.test(name));

  it.runIf(Boolean(quizFilename))("assembles all 12 full quiz prompts with a source-checked provider fixture", async () => {
    const quiz = await paper("quiz-2020", 2020, readFileSync(quizFilename!));
    // The supplied document has one headed question per page and an explicit Answer line after the choices.
    const selected = Array.from({ length: 12 }, (_, index) => {
      const page = quiz.blocks.filter(block => block.page === index + 1);
      const start = page.findIndex(block => block.text.startsWith(`Question ${index + 1} (`));
      const end = page.findIndex(block => /^Answer\s*:/i.test(block.text));
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeGreaterThan(start + 1);
      const blocks = page.slice(start, end);
      return { paperId: quiz.id, blockIds: blocks.map(block => block.id), key: normalizeQuestionText(blocks.map(block => block.text).join("\n")) };
    }).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(selected.map(({ paperId, blockIds }, index) => grouped(index + 1, 1, { paperId, blockIds }))));
    const result = await requestAiExamBank([quiz], { env, fetcher });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const displayed = result.value.map(group => fullQuestionText(group.occurrences[0].text));
    expect(displayed).toHaveLength(12);
    expect(displayed.every(text => text.includes("◦") && !/Answer\s*:|THS|Figure 1/i.test(text))).toBe(true);
    expect(displayed.find(text => text.startsWith("Suppose f ( x ) is infinitely"))).toMatch(/f\s*′′[\s\S]*Then f \(2\) is equal to/);
    const math = result.value.flatMap(group => group.occurrences).find(item => item.text.startsWith("Question 8"))!;
    const answer = quiz.blocks.find(block => block.page === 8 && /^Answer\s*:/i.test(block.text));
    const regions = pdfQuestionRegions(quiz.blocks, math.blockIds, isPageFurniture);
    expect(regions).toMatchObject([{ page: 8 }]);
    expect(answer?.bounds?.top).toBeGreaterThan(regions[0].bottom + 5);
    const tier = "VERY_LIKELY" as const;
    const html = renderToStaticMarkup(createElement(ConsolidatedExamView, { sections: [{ tier, questions: displayed.map((text, index) => ({
      id: String(index), position: index + 1, rank: index + 1, text, paperCount: 1, totalPapers: 1, tier,
      papers: [{ id: quiz.id, title: "Quiz", year: quiz.year, examType: null, term: null, professor: null }],
    })) }] }));
    expect(html.match(/id="question-\d+"/g)).toHaveLength(12);
    expect(html).toContain(`/files/${quiz.id}`);
    expect(html).not.toMatch(/Answer\s*:|THS|Figure 1/i);
  });

  it.runIf(process.env.AI_EXAM_LIVE_TEST === "true")("extracts the 12 quiz questions with the configured DeepSeek model", async () => {
    expect(quizFilename, "Put Quiz 2 Spring 2020 in the repo root").toBeDefined();
    const quiz = await paper("quiz-2020", 2020, readFileSync(quizFilename!));
    const result = await requestAiExamBank([quiz]);
    expect(result.ok, result.ok ? undefined : JSON.stringify(result)).toBe(true);
    if (!result.ok) return;
    const texts = result.value.flatMap(group => group.occurrences.map(occurrence => occurrence.text));
    expect(texts).toHaveLength(12);
    expect(texts.map(text => Number(/^Question\s+(\d+)/i.exec(text)?.[1])).sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, index) => index + 1));
    expect(texts.every(text => text.includes("◦") && !/Answer\s*:|THS|Figure 1/i.test(text))).toBe(true);
  }, 100_000);
});

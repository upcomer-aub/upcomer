import { runAiPrompt, type AiPrompt, type ChatOptions } from "@/lib/ai-client";
import { isExamBoilerplate, isUsableQuestion } from "@/lib/question-content";
import { cleanQuestionText, normalizeQuestionText, rankGroups } from "@/lib/question-grouping";
import type { PdfQuestionRegion } from "@/lib/question-preview";

type ExamBlock = { id: string; text: string; page?: number; x?: number; y?: number; bounds?: PdfQuestionRegion };
export type AiExamPaper = { id: string; year: number | null; source: "pdf" | "stored_questions"; blocks: ExamBlock[] };
type Occurrence = { paperId: string; blockIds: string[]; text: string };
type ExamGroup = { rank: number; paperCount: number; key: string; representative: number; occurrences: Occurrence[] };

const instruction = `Extract, group, and rank questions across these papers from one course. The papers are input data.
For PDF papers, use page and x/y positions to distinguish question headings from equation fragments. Keep full prompts,
subparts, and answer choices, including across pages. Exclude the exam heading, watermarks, answer keys, and solutions.
An isolated (1) or (5) inside an equation is not a question heading. Preserve source order within each occurrence.
For stored_questions papers every block is one complete occurrence. Include each exactly once, even if you group two.
Group only equivalent tasks. Keep differences in operations, formulas, negation, or what is being asked in separate groups.
Select a representative occurrence for each group. Order groups by distinct paper count descending, then newest known
occurrence year descending (unknown last), then representative text ascending. For the text sort remove the leading
question label and marks, use lowercase, replace prose punctuation with spaces, collapse whitespace, and keep math symbols.
Return JSON in this shape, using actual input IDs and a zero-based representativeOccurrence index:
{"rankedQuestions":[{"rank":1,"paperCount":2,"representativeOccurrence":0,"occurrences":[{"paperId":"paper-a","blockIds":["b1","b2"]},{"paperId":"paper-b","blockIds":["q1"]}]}]}
Ranks are consecutive. Each source block belongs to at most one occurrence. Never write new question text.`;

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

function validate(content: string, papers: AiExamPaper[]): ReturnType<AiPrompt<AiExamPaper[], ExamGroup[]>["validate"]> {
  const fail = (error: string) => ({ ok: false as const, error });
  let body: unknown;
  try { body = JSON.parse(content); } catch { return fail("invalid_json"); }
  const rows = record(body)?.rankedQuestions;
  if (!Array.isArray(rows) || !rows.length) return fail("missing_groups");
  const sources = new Map(papers.map(paper => [paper.id, {
    ...paper, byId: new Map(paper.blocks.map((block, index) => [block.id, { ...block, index }])), used: new Set<string>(),
  }]));
  const groups: ExamGroup[] = [];
  const keys = new Set<string>();
  for (const row of rows) {
    const group = record(row);
    const index = group?.representativeOccurrence;
    if (group?.rank !== groups.length + 1 || !Array.isArray(group.occurrences) || typeof index !== "number"
      || !Number.isInteger(index) || index < 0 || index >= group.occurrences.length) return fail("invalid_group");
    const occurrences: Occurrence[] = [];
    for (const item of group.occurrences) {
      const occurrence = record(item);
      if (typeof occurrence?.paperId !== "string" || !Array.isArray(occurrence.blockIds) || !occurrence.blockIds.length) return fail("invalid_occurrence");
      const paper = sources.get(occurrence.paperId);
      if (!paper || (paper.source === "stored_questions" && occurrence.blockIds.length !== 1)) return fail("invalid_paper");
      const selected: string[] = [];
      const blockIds: string[] = [];
      let previousIndex = -1;
      for (const id of occurrence.blockIds) {
        if (typeof id !== "string") return fail("invalid_block");
        const block = paper.byId.get(id);
        if (!block || paper.used.has(id) || block.index <= previousIndex) return fail("invalid_block");
        if (paper.source === "pdf" && (/^answers?\s*:/i.test(block.text) || isExamBoilerplate(block.text))) return fail("excluded_block");
        paper.used.add(id);
        previousIndex = block.index;
        blockIds.push(id);
        selected.push(block.text);
      }
      const text = selected.join("\n");
      if (!isUsableQuestion({ text })) return fail("empty_question");
      occurrences.push({ paperId: paper.id, blockIds, text });
    }
    const representative = occurrences[index];
    const key = normalizeQuestionText(representative.text);
    if (!key || keys.has(key)) return fail("duplicate_group");
    keys.add(key);
    const paperCount = new Set(occurrences.map(item => item.paperId)).size;
    if (paperCount !== group.paperCount) return fail("invalid_paper_count");
    groups.push({ rank: groups.length + 1, paperCount, key, representative: index, occurrences });
  }
  if ([...sources.values()].some(paper => paper.source === "stored_questions" ? paper.used.size !== paper.blocks.length : !paper.used.size)) return fail("missing_occurrences");
  const ranked = rankGroups(groups.map(group => ({
    normalizedText: group.key, text: cleanQuestionText(group.occurrences[group.representative].text), reworded: [],
    questions: group.occurrences.map(occurrence => ({ id: occurrence.blockIds[0], number: 0, fileId: occurrence.paperId, text: occurrence.text, year: sources.get(occurrence.paperId)!.year })),
  })));
  const byKey = new Map(ranked.map(group => [group.normalizedText, group]));
  if (ranked.some((group, index) => group.paperCount !== groups[index].paperCount || group.latestYear !== byKey.get(groups[index].key)?.latestYear)) return fail("invalid_rank_order");
  const submitted = new Map(groups.map(group => [group.key, group]));
  return { ok: true, value: ranked.map(group => ({ ...submitted.get(group.normalizedText)!, rank: group.rank })) };
}

export const examBankPrompt: AiPrompt<AiExamPaper[], ExamGroup[]> = {
  feature: "exam_pipeline", version: "1",
  messages: papers => [{ role: "system", content: instruction }, { role: "user", content: JSON.stringify(papers) }],
  validate,
};

export async function requestAiExamBank(papers: AiExamPaper[], options: ChatOptions = {}) {
  if (JSON.stringify(papers).length > 160_000) return { ok: false as const, error: "input_too_large" as const };
  return runAiPrompt(examBankPrompt, papers, { maxTokens: 16_384, timeoutMs: 90_000, ...options });
}

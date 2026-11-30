import { isAiConfigured, runAiPrompt, type AiPrompt, type ChatOptions } from "@/lib/ai-client";
import { boundedText, delimitedJsonMessages, hasFields } from "@/lib/ai-prompt-data";
import { markRubricPoints, type AnswerKeyInput, type Marking } from "@/lib/mock-marking-rules";

export function mockGradingMode(env = process.env) {
  if (!isAiConfigured(env)) return "keyword";
  const mode = env.AI_MOCK_GRADING_MODE?.trim() || "ai";
  return mode === "shadow" || mode === "ai" ? mode : "keyword";
}

export const usesMockAiGrading = () => mockGradingMode() !== "keyword";

export type WrittenAnswer = { position: number; question: string; answer: string; rubric: NonNullable<AnswerKeyInput> };
type Verdict = { point: number; verdict: "met" | "not_met" | "uncertain"; quote: string; reason: string };
type Grading = { position: number; verdicts: Verdict[] };

const invalid = { ok: false as const, error: "invalid_verdicts" };
const prompt: AiPrompt<WrittenAnswer[], Grading[]> = {
  feature: "mock_grading", version: "1",
  messages: input => delimitedJsonMessages(
    `Grade each written answer only against its approved rubric. Assess every key point independently. Use the question and worked explanation to interpret the rubric, without adding criteria. Accept correct paraphrases and equivalent reasoning. A negation, contradiction, or keyword list without the required meaning does not meet the point. Do not give credit for knowledge you infer but the student did not show. Use uncertain when the answer or rubric is ambiguous. Return {"grades":[{"position":1,"verdicts":[{"point":1,"verdict":"met","quote":"exact contiguous words from the answer","reason":"brief reason"}]}]}. Use each supplied position exactly once and one verdict per rubric point, numbered from 1. Include a short exact quote when the verdict is met. For not_met or uncertain the quote may be empty. Use at most 300 characters per quote and 250 per reason. Do not provide scores.`,
    { items: input },
  ),
  validate(content, input) {
    if (content.length > 45_000) return invalid;
    let data: unknown;
    try { data = JSON.parse(content); } catch { return invalid; }
    if (!hasFields(data, ["grades"]) || !Array.isArray(data.grades) || data.grades.length !== input.length) return invalid;
    const items = new Map(input.map(item => [item.position, item]));
    const grades: Grading[] = [];
    for (const entry of data.grades) {
      if (!hasFields(entry, ["position", "verdicts"]) || typeof entry.position !== "number" || !Array.isArray(entry.verdicts)) return invalid;
      const item = items.get(entry.position);
      if (!item || entry.verdicts.length !== item.rubric.keyPoints.length) return invalid;
      items.delete(entry.position);
      const verdicts = new Map<number, Verdict>();
      for (const point of entry.verdicts) {
        if (!hasFields(point, ["point", "verdict", "quote", "reason"]) || typeof point.point !== "number" || !Number.isInteger(point.point)
          || point.point < 1 || point.point > item.rubric.keyPoints.length || verdicts.has(point.point)
          || (point.verdict !== "met" && point.verdict !== "not_met" && point.verdict !== "uncertain")
          || !boundedText(point.reason, 250) || !boundedText(point.quote, 300, point.verdict === "met" ? 1 : 0)
          || (point.quote.length > 0 && (!point.quote.trim() || !item.answer.includes(point.quote)))) return invalid;
        verdicts.set(point.point, { point: point.point, verdict: point.verdict, quote: point.quote, reason: point.reason.trim() });
      }
      grades.push({ position: item.position, verdicts: [...verdicts.values()].sort((a, b) => a.point - b.point) });
    }
    return { ok: true, value: grades };
  },
};

export type AiAnswerMark = { status: "graded"; marking: Marking } | { status: "uncertain" | "unavailable" };

// Up to five answers per request leaves room for the model to assess every point of a ten-point rubric.
export async function gradeWrittenAnswers(input: WrittenAnswer[], options: ChatOptions = {}) {
  const grades = new Map<number, AiAnswerMark>();
  const eligible = input.filter(item => item.question.length <= 12_000);
  for (const item of input) grades.set(item.position, { status: "unavailable" });
  const batches = Array.from({ length: Math.ceil(eligible.length / 5) }, (_, index) => eligible.slice(index * 5, index * 5 + 5));
  await Promise.all(batches.map(async batch => {
    const result = await runAiPrompt(prompt, batch, { maxTokens: 8_192, ...options });
    if (!result.ok) return;
    const byPosition = new Map(batch.map(item => [item.position, item.rubric]));
    for (const { position, verdicts } of result.value) {
      if (verdicts.some(point => point.verdict === "uncertain")) {
        grades.set(position, { status: "uncertain" });
        continue;
      }
      const marking = markRubricPoints(byPosition.get(position)!, verdicts.map(point => point.verdict === "met"));
      const notes = verdicts.map(point => `Point ${point.point} (${point.verdict === "met" ? "covered" : "missed"}): ${point.reason}`);
      marking.feedback = [marking.feedback, `AI rubric assessment\n${notes.join("\n")}`].filter(Boolean).join("\n\n");
      grades.set(position, { status: "graded", marking });
    }
  }));
  return grades;
}

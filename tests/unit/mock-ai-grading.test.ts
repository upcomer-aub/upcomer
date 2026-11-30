import { describe, expect, it, vi } from "vitest";
import { gradeWrittenAnswers, mockGradingMode, type WrittenAnswer } from "@/lib/mock-ai-grading";
import { creditOf, markAnswer } from "@/lib/mock-marking-rules";

const samples: WrittenAnswer[] = [
  { position: 1, question: "Does TCP provide reliable delivery?", answer: "TCP is not reliable.", rubric: { keyPoints: ["TCP is reliable"], explanation: "TCP provides reliable delivery." } },
  { position: 2, question: "What does TCP do when segments are lost?", answer: "Packets can be dropped, then TCP sends them again.", rubric: { keyPoints: ["TCP retransmits lost segments"], explanation: "Resending lost data is retransmission." } },
  { position: 3, question: "Describe the TCP three-way handshake.", answer: "The client sends SYN. The server replies SYN-ACK. After that, the client sends nothing.", rubric: { keyPoints: ["Client sends SYN", "Server replies SYN-ACK", "Client sends ACK"], explanation: "A final ACK from the client completes the handshake." } },
  { position: 4, question: "Does UDP guarantee message delivery?", answer: "UDP confirms every message got there.", rubric: { keyPoints: ["UDP does not guarantee delivery"], explanation: "UDP does not acknowledge delivery." } },
];
const expected = ["INCORRECT", "CORRECT", "PARTIAL", "INCORRECT"];
const env: NodeJS.ProcessEnv = { NODE_ENV: "test", DEEPSEEK_API_KEY: "fixture-key" };
const assessment = (point: number, verdict: string, quote = "") => ({ point, verdict, quote, reason: "Fixture assessment." });
const fixture = [
  { position: 1, verdicts: [assessment(1, "not_met", "not reliable")] },
  { position: 2, verdicts: [assessment(1, "met", "TCP sends them again")] },
  { position: 3, verdicts: [assessment(3, "not_met", "the client sends nothing"), assessment(1, "met", "The client sends SYN"), assessment(2, "met", "The server replies SYN-ACK")] },
  { position: 4, verdicts: [assessment(1, "not_met")] },
];
const response = (grades: unknown) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ grades }) } }] }));

describe("mock AI grading", () => {
  it("defaults to AI with a provider and honors explicit grading modes", () => {
    expect(mockGradingMode(env)).toBe("ai");
    expect(mockGradingMode({ ...env, AI_MOCK_GRADING_MODE: "shadow" })).toBe("shadow");
    expect(mockGradingMode({ ...env, AI_MOCK_GRADING_MODE: "keyword" })).toBe("keyword");
    expect(mockGradingMode({ NODE_ENV: "test", AI_MOCK_GRADING_MODE: "ai" })).toBe("keyword");
  });

  it("turns validated rubric decisions into the existing grade and partial-credit format", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(fixture));
    const marks = await gradeWrittenAnswers(samples, { env, fetcher });
    expect([...marks.values()].map(mark => mark.status === "graded" ? mark.marking.outcome : mark.status)).toEqual(expected);
    const partial = marks.get(3);
    expect(partial).toMatchObject({ status: "graded", marking: { matchedPoints: ["Client sends SYN", "Server replies SYN-ACK"], missedPoints: ["Client sends ACK"] } });
    expect(partial?.status === "graded" && creditOf(partial.marking)).toBe(2 / 3);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([
    [assessment(1, "met", "invented evidence"), "unavailable"],
    [assessment(2, "not_met"), "unavailable"],
    [assessment(1, "met"), "unavailable"],
    [assessment(1, "uncertain"), "uncertain"],
  ])("declines unusable verdict %j with status %s", async (verdict, status) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response([{ position: 1, verdicts: [verdict] }]));
    expect((await gradeWrittenAnswers(samples.slice(0, 1), { env, fetcher })).get(1)).toEqual({ status });
  });

  it.runIf(process.env.AI_MOCK_GRADING_LIVE_TEST === "true")("checks a live model against four hand-marked answers and compares keyword marking", async () => {
    const baseline = samples.map(sample => markAnswer(sample.answer, sample.rubric).outcome);
    const ai = [...(await gradeWrittenAnswers(samples)).values()].map(mark => mark.status === "graded" ? mark.marking.outcome : mark.status);
    console.log(JSON.stringify({ expected, keyword: baseline, ai }));
    expect(ai).toEqual(expected);
  }, 55_000);
});

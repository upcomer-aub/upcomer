import { describe, expect, it } from "vitest";
import { detectExamType, normalizeFileName } from "@/lib/exam-type-detection";
import { detectUploadExamType, firstPagesText } from "@/lib/exam-type-detection-server";
import { linesPdf } from "../integration/fixtures/layout-pdf";

const fromName = (fileName: string) => detectExamType(fileName)?.type ?? null;
const fromText = (text: string) => detectExamType("", text)?.type ?? null;

describe("detectExamType", () => {
  it("finds a final", () => {
    for (const name of ["EECE350_Final_2024.pdf", "final.pdf", "FINAL EXAM.pdf", "eece350-finals.pdf", "Final2024.pdf"]) expect(fromName(name)).toBe("FINAL");
  });
  it("finds a midterm, with or without a hyphen or space", () => {
    for (const name of ["Midterm 2023.pdf", "mid-term.pdf", "MID_TERM_fall.pdf", "midterms.pdf"]) expect(fromName(name)).toBe("MIDTERM");
  });
  it("finds Exam 1 as a number, a word, or an upper-case roman numeral", () => {
    for (const name of ["Exam 1.pdf", "exam1.pdf", "EECE350_Exam_1_Fall.pdf", "Exam #1.pdf", "Exam One.pdf", "First exam.pdf", "Exam I.pdf", "test 1.pdf"]) expect(fromName(name)).toBe("EXAM_1");
  });
  it("finds Exam 2 the same ways", () => {
    for (const name of ["Exam 2.pdf", "exam2.pdf", "Exam_2.pdf", "Exam Two.pdf", "Second Exam.pdf", "Exam II.pdf"]) expect(fromName(name)).toBe("EXAM_2");
  });
  it("never reads Exam 12 as Exam 1, Exam II as Exam I, or a lower-case \"I\" as a numeral", () => {
    expect(fromName("Exam 12.pdf")).toBeNull();
    expect(fromName("Exam 21.pdf")).toBeNull();
    expect(fromName("Exam II.pdf")).toBe("EXAM_2");
    expect(fromText("Before the exam I studied hard.")).toBeNull();
    expect(fromText("finalize the design")).toBeNull();
  });
  it("returns null when nothing matches", () => {
    expect(detectExamType("scan_0042.pdf", "Question 1. Define latency.")).toBeNull();
    expect(detectExamType("quiz 3.pdf", "Quiz 3")).toBeNull();
    expect(detectExamType("")).toBeNull();
  });
  it("prefers the file name over the text, and says where it found the clue", () => {
    expect(detectExamType("EECE350 Final.pdf", "Midterm Exam")).toEqual({ type: "FINAL", from: "file_name", clue: "Final" });
    expect(detectExamType("scan.pdf", "American University of Beirut\nEECE 350 — Midterm Exam\nFall 2024")).toEqual({ type: "MIDTERM", from: "text", clue: "Midterm" });
  });
  it("takes the earliest clue in the text", () => {
    expect(fromText("Exam 2, Fall 2024. The final will cover everything.")).toBe("EXAM_2");
    expect(fromText("Final Exam. Unlike Exam 1, this one is closed book.")).toBe("FINAL");
  });
  it("splits a file name into words", () => {
    expect(normalizeFileName("C:\\exams\\EECE350_Exam1-Fall2024.pdf")).toBe("EECE 350 Exam 1 Fall 2024");
  });
});

describe("detection on an uploaded file", () => {
  it("reads only the first two pages of a PDF", async () => {
    const bytes = linesPdf([["Course EECE 350", "Second Exam", "1. Define latency."], ["2. Define jitter."], ["Final remarks on page 3"]]);
    const text = await firstPagesText(bytes);
    expect(text).toContain("Second Exam");
    expect(text).toContain("Define jitter");
    expect(text).not.toContain("page 3");
    expect(await detectUploadExamType("scan.pdf", bytes)).toEqual({ type: "EXAM_2", from: "text", clue: "Second Exam" });
  });
  it("uses the file name before reading the PDF, and has no text for a file that isn't a PDF", async () => {
    expect(await detectUploadExamType("Midterm.pdf", new TextEncoder().encode("not a pdf"))).toMatchObject({ type: "MIDTERM", from: "file_name" });
    expect(await firstPagesText(new TextEncoder().encode("not a pdf"))).toBe("");
    expect(await detectUploadExamType("scan.pdf", new TextEncoder().encode("not a pdf"))).toBeNull();
  });
});

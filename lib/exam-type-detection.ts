import type { OfferedExamType } from "@/lib/file-metadata-rules";

// Which exam a paper is, guessed from its file name and the text of its first pages. Pure (no database, no PDF reading), so
// the upload forms run it in the browser on the file name, and the server runs it on the PDF's first pages. A guess is only
// ever pre-selected for the uploader to confirm; it is never saved on its own. Nothing here is logged.

export type DetectedExamType = { type: OfferedExamType; from: "file_name" | "text"; clue: string };

// The roman numeral must be upper case in the original ("Exam I", "Exam II") and not run on into a lower-case word, so
// "the exam I took" is not Exam 1.
const PATTERNS: Array<{ type: OfferedExamType; pattern: RegExp; romanCase?: boolean }> = [
  { type: "FINAL", pattern: /\bfinals?\b/gi },
  { type: "MIDTERM", pattern: /\bmid[\s-]?terms?\b/gi },
  { type: "EXAM_1", pattern: /\b(?:exam|test)\s*(?:#|no\.?|number)?\s*(?:1|one)\b/gi },
  { type: "EXAM_1", pattern: /\bfirst\s+(?:exam|test)\b/gi },
  { type: "EXAM_1", pattern: /\b(?:exam|test)\s+(I)\b/gi, romanCase: true },
  { type: "EXAM_2", pattern: /\b(?:exam|test)\s*(?:#|no\.?|number)?\s*(?:2|two)\b/gi },
  { type: "EXAM_2", pattern: /\bsecond\s+(?:exam|test)\b/gi },
  { type: "EXAM_2", pattern: /\b(?:exam|test)\s+(II)\b/gi, romanCase: true },
];

// File names join words with _ - . and run words into numbers ("EECE350_Exam1_Fall2024.pdf"): those become spaces. The
// extension is dropped first.
export function normalizeFileName(fileName: string) {
  const base = fileName.replace(/^.*[\\/]/, "").replace(/\.[a-z0-9]{1,5}$/i, "");
  return base.replace(/[_.\-+]+/g, " ").replace(/([a-z])(\d)/gi, "$1 $2").replace(/(\d)([a-z])/gi, "$1 $2");
}

// The earliest clue in the text, or null. Two clues for different types: the one that comes first wins (a paper's header
// comes before any mention of another exam).
function firstClue(text: string): { type: OfferedExamType; clue: string } | null {
  let best: { type: OfferedExamType; clue: string; index: number } | null = null;
  for (const { type, pattern, romanCase } of PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      if (romanCase && (match[1] !== match[1].toUpperCase() || /^[ \t]+[a-z]/.test(text.slice(match.index! + match[0].length)))) continue;
      if (!best || match.index! < best.index) best = { type, clue: match[0].replace(/\s+/g, " ").trim(), index: match.index! };
      break;
    }
  }
  return best && { type: best.type, clue: best.clue };
}

// The file name decides when it has a clue; otherwise the first pages' text does. Null when neither has one.
export function detectExamType(fileName: string, firstPagesText = ""): DetectedExamType | null {
  const fromName = firstClue(normalizeFileName(fileName));
  if (fromName) return { ...fromName, from: "file_name" };
  const fromText = firstClue(firstPagesText);
  return fromText && { ...fromText, from: "text" };
}

// The refusal of an exam sent without its type, when a type was detected and is now pre-selected.
export const CONFIRM_DETECTED_TYPE = "Check the detected exam type and submit again.";

export const detectedFromLabel = (from: DetectedExamType["from"]) => (from === "file_name" ? "the file name" : "the first page");

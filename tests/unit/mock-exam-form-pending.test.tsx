import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// While a mock exam is being made, the form's button is disabled and shows a spinner and "Generating…" (the spinner is
// hidden from screen readers; the text says what is happening). Otherwise it is the usual "Generate mock exam" button.
const pending = vi.hoisted(() => ({ value: false }));
vi.mock("react", async importOriginal => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useActionState: (_action: unknown, initial: unknown) => [initial, vi.fn(), pending.value] };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/courses/[courseId]/mock-exams/actions", () => ({ createMockExamAction: vi.fn() }));
import { MockExamForm } from "@/components/mock-exam-form";

const options = { total: 12, topics: [], generated: 0 };
const button = () => /<button[^>]*type="submit"[^>]*>.*?<\/button>/.exec(renderToStaticMarkup(<MockExamForm courseId="course-a" options={options} />))![0];

describe("the Generate mock exam button", () => {
  it("is the usual button when nothing is being sent", () => {
    pending.value = false;
    expect(button()).toBe('<button class="button button-lg" type="submit">Generate mock exam</button>');
  });
  it("is disabled with a spinner and \"Generating…\" while the exam is being made", () => {
    pending.value = true;
    expect(button()).toBe('<button class="button button-lg" type="submit" disabled=""><span class="spinner" aria-hidden="true"></span>Generating…</button>');
  });
});

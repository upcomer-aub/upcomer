// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UploadForm } from "@/components/upload-form";

const courses = [{ id: "course-a", code: "EECE350", name: "Computer Networks", professors: [] }];
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const typeSelect = () => screen.getByLabelText("Exam type") as HTMLSelectElement;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("admin upload form: exam type detection", () => {
  it("pre-selects the type detected from the file name, so the admin only confirms it", () => {
    render(<UploadForm category="EXAM" courses={courses} terms={[]} initialCourseId="course-a" />);
    fireEvent.change(fileInput(), { target: { files: [new File(["%PDF-1.4"], "EECE350 Exam II Fall.pdf")] } });
    expect(typeSelect().value).toBe("EXAM_2");
    expect(screen.getByTestId("exam-type-detected").textContent).toBe("Detected: Exam 2 (from the file name)");
  });
  it("after a refusal, pre-selects the type the server found in the PDF and asks to confirm it", async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: false, json: async () => ({ reason: "type_required", error: "Choose the exam type: Exam 1, Exam 2, Midterm, or Final.", detected: { type: "MIDTERM", from: "text", clue: "Midterm" } }) });
    vi.stubGlobal("fetch", fetch);
    render(<UploadForm category="EXAM" courses={courses} terms={[]} initialCourseId="course-a" />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Scan" } });
    fireEvent.change(fileInput(), { target: { files: [new File(["%PDF-1.4"], "scan.pdf")] } });
    expect(typeSelect().value).toBe("");
    fireEvent.submit(fileInput().form!);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Check the detected exam type and upload again."));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(typeSelect().value).toBe("MIDTERM");
    expect(screen.getByTestId("exam-type-detected").textContent).toBe("Detected: Midterm (from the first page)");
  });
  it("shows the plain message when nothing was detected", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ reason: "type_required", error: "Choose the exam type: Exam 1, Exam 2, Midterm, or Final.", detected: null }) }));
    render(<UploadForm category="EXAM" courses={courses} terms={[]} initialCourseId="course-a" />);
    fireEvent.submit(fileInput().form!);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Choose the exam type: Exam 1, Exam 2, Midterm, or Final."));
    expect(typeSelect().value).toBe("");
  });
  it("offers no exam type for a material", () => {
    render(<UploadForm category="MATERIAL" courses={courses} terms={[]} />);
    expect(screen.queryByLabelText("Exam type")).toBeNull();
  });
});

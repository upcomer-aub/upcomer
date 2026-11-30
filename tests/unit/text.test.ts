import { describe, expect, it } from "vitest";
import { cleanText, readString } from "@/lib/text";

describe("cleanText (fix list T1)", () => {
  it("removes every null character and leaves the rest as it was", () => {
    expect(cleanText("\u0000")).toBe("");
    expect(cleanText(" TCP\u0000 and \u0000UDP ")).toBe(" TCP and UDP ");
    expect(cleanText("Ünïcode ✓ %00 text")).toBe("Ünïcode ✓ %00 text");
  });
});

describe("readString (fix list T1)", () => {
  it("reads a text field without null characters", () => {
    const data = new FormData();
    data.set("title", "Midterm\u0000 tips");
    expect(readString(data, "title")).toBe("Midterm tips");
  });
  it("gives an empty string for a missing field or a file", () => {
    const data = new FormData();
    data.set("file", new Blob(["%PDF-1.4"]), "a.pdf");
    expect(readString(data, "missing")).toBe("");
    expect(readString(data, "file")).toBe("");
  });
});

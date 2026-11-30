import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import NotFound from "@/app/not-found";

describe("not-found page (fix list S5)", () => {
  it("links back to the course catalog", () => {
    const html = renderToStaticMarkup(<NotFound />);
    expect(html).toContain("Not found");
    expect(html).toContain('<a href="/">Browse courses</a>');
  });
});

import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Task 2, change C5 (QA 1.8): the header's Log in and Sign up bring a visitor back to the page they were on, and the login
// page says so. Only same-site paths are carried; the server checks "next" again before redirecting.
const nav = vi.hoisted(() => ({ pathname: "/" as string | null, search: "" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }));
vi.mock("@/lib/auth", () => ({ safeNext: (next?: string | null, fallback = "/my-courses") => next && /^\/(?![/\\])[^\s]*$/.test(next) ? next : fallback }));
vi.mock("@/lib/auth-actions", () => ({ logInAction: vi.fn() }));
import { AuthLinks, authHref } from "@/components/auth-links";
import LoginPage from "@/app/login/page";

describe("authHref", () => {
  it("returns to the page and its query", () => {
    expect(authHref("/login", "/courses/course-a", "")).toBe("/login?next=%2Fcourses%2Fcourse-a");
    expect(authHref("/signup", "/courses", "q=eece")).toBe("/signup?next=%2Fcourses%3Fq%3Deece");
  });
  it("adds nothing on the home page or before the address is known", () => {
    expect(authHref("/login", "/", "")).toBe("/login");
    expect(authHref("/login", null, "")).toBe("/login");
  });
  it("keeps an auth page's own next, and never points back at the auth page itself", () => {
    expect(authHref("/signup", "/login", "next=%2Fcourses%2Fcourse-a")).toBe("/signup?next=%2Fcourses%2Fcourse-a");
    expect(authHref("/login", "/signup", "")).toBe("/login");
    expect(authHref("/login", "/forgot-password", "")).toBe("/login");
  });
  it.each(["//evil.example.com", "https://evil.example.com", "/\\evil.example.com"])("drops the off-site next %j on an auth page", next => {
    expect(authHref("/signup", "/login", `next=${encodeURIComponent(next)}`)).toBe("/signup");
  });
});

describe("the header's auth links", () => {
  it("point back to the current page", () => {
    nav.pathname = "/courses/course-a/exams";
    nav.search = "";
    const html = renderToStaticMarkup(<AuthLinks />);
    expect(html).toContain('href="/login?next=%2Fcourses%2Fcourse-a%2Fexams"');
    expect(html).toContain('href="/signup?next=%2Fcourses%2Fcourse-a%2Fexams"');
  });
});

describe("the login page", () => {
  const render = async (params: Record<string, string>) => renderToStaticMarkup(await LoginPage({ searchParams: Promise.resolve(params) }));
  it("says it returns to the page the visitor was on", async () => {
    expect(await render({ next: "/courses/course-a" })).toContain("Log in to go back to the page you were on.");
  });
  it("keeps the usual line without a safe next", async () => {
    expect(await render({})).toContain("Log in to open My Courses.");
    expect(await render({ next: "//evil.example.com" })).toContain("Log in to open My Courses.");
  });
});

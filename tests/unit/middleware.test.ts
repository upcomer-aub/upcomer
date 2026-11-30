import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { config, middleware, PROTECTED_PATHS } from "@/middleware";
import { SESSION_COOKIE } from "@/lib/session-cookie";

const location = (response: Response) => {
  const url = response.headers.get("location");
  return url ? new URL(url).pathname + new URL(url).search : null;
};

const request = (path: string, withCookie = false) => {
  const next = new NextRequest(new URL(path, "http://127.0.0.1:3000"));
  if (withCookie) next.cookies.set(SESSION_COOKIE, "raw-token");
  return next;
};

describe("login redirect middleware", () => {
  it("sends a visitor with no session cookie to the login page with the page to come back to", () => {
    const response = middleware(request("/my-courses"));
    expect(response.status).toBe(307);
    expect(location(response)).toBe("/login?next=%2Fmy-courses");
  });
  it("keeps the query string of the page the visitor wanted", () => {
    const response = middleware(request("/admin/uploads?category=EXAM"));
    expect(location(response)).toBe("/login?next=%2Fadmin%2Fuploads%3Fcategory%3DEXAM");
  });
  it("lets a request with a session cookie through, leaving the real check to the page", () => {
    const response = middleware(request("/my-courses", true));
    expect(location(response)).toBeNull();
  });
  it("asks for a login on My Courses, submissions, the profile and the admin area only, so browsing stays open", () => {
    expect(PROTECTED_PATHS).toEqual(["/my-courses", "/submit", "/my-submissions", "/profile", "/admin"]);
    for (const path of ["/my-courses/x", "/submit", "/my-submissions", "/profile/edit", "/admin", "/admin/reports?page=2"]) {
      expect(middleware(request(path)).status).toBe(307);
    }
    for (const path of ["/", "/?q=tcp", "/courses/course-eece350/exam", "/login", "/administer", "/submitted", "/files/abc"]) {
      expect(location(middleware(request(path)))).toBeNull();
    }
  });
});

describe("null-character guard (fix list T1)", () => {
  // Every address QA found with a 500 (T1 and S2).
  it.each([
    "/?facultyId=%00", "/?professorId=%00", "/?q=%00", "/?q=tcp%00udp",
    "/courses/course-eece350/questions?q=%00", "/courses/course-eece350/questions?termId=%00", "/courses/course-eece350/questions?professorId=%00",
    "/courses/course-eece350/advice?examId=%00", "/files/%00", "/courses/%00/exam", "/admin/reports?page=%00",
  ])("answers %s with 400, before any page runs", path => {
    for (const withCookie of [false, true]) {
      const response = middleware(request(path, withCookie));
      expect(response.status).toBe(400);
      expect(location(response)).toBeNull();
    }
  });
  it("lets other encoded characters through", () => {
    expect(middleware(request("/?q=%2500")).status).not.toBe(400);
    expect(middleware(request("/?q=50%25")).status).not.toBe(400);
  });
  it("runs on every route except Next.js build files and the icon", () => {
    const [pattern] = config.matcher;
    const covers = (path: string) => new RegExp(`^${pattern.replace("/((?!", "/(?!").replace(").*)", ").*")}$`).test(path);
    for (const path of ["/", "/files/x", "/courses/a/questions", "/api/submissions", "/admin"]) expect(covers(path)).toBe(true);
    for (const path of ["/_next/static/chunk.js", "/_next/image", "/favicon.ico"]) expect(covers(path)).toBe(false);
  });
});

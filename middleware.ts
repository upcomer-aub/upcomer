import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/session-cookie";

// Pages that need a logged-in user: a visitor with no session cookie is sent to log in first. Each entry covers the page
// and everything under it. The real check stays with the page (requireUser/requireAdmin).
export const PROTECTED_PATHS = ["/my-courses", "/submit", "/my-submissions", "/profile", "/admin"];

const isProtected = (pathname: string) => PROTECTED_PATHS.some(path => pathname === path || pathname.startsWith(`${path}/`));

// An encoded null character anywhere in the address (fix list T1). PostgreSQL refuses it in text, so no page can use it.
const NULL_IN_ADDRESS = /%00/;

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (NULL_IN_ADDRESS.test(request.url) || NULL_IN_ADDRESS.test(pathname + search)) {
    return new NextResponse("Bad request", { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  if (!isProtected(pathname) || request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const login = new URL("/login", request.url);
  login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

// Every route, for the null-character guard; Next.js build files and the icon are left out.
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };

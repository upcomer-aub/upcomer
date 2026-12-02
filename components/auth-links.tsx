"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { safeNext } from "@/lib/session-cookie";

// Task 2 (C5, QA 1.8): the header's Log in and Sign up return a visitor to the page they were on. On the auth pages
// themselves the links keep the page's own "next" instead. The server checks "next" again (safeNext) before using it.
const AUTH_PAGES = new Set(["/login", "/signup", "/forgot-password", "/reset-password"]);

export function authHref(base: "/login" | "/signup", pathname: string | null, search: string) {
  if (!pathname || pathname === "/") return base;
  const next = AUTH_PAGES.has(pathname) ? safeNext(new URLSearchParams(search).get("next"), "") : safeNext(pathname + (search ? `?${search}` : ""), "");
  return next ? `${base}?next=${encodeURIComponent(next)}` : base;
}

function Links({ login, signup }: { login: string; signup: string }) {
  return <><Link href={login}>Log in</Link><Link className="nav-cta" href={signup}>Sign up</Link></>;
}

function CurrentPageLinks() {
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  return <Links login={authHref("/login", pathname, search)} signup={authHref("/signup", pathname, search)} />;
}

// Plain links until the address is known (and on pages rendered ahead of time), so the header always has both.
export function AuthLinks() {
  return <Suspense fallback={<Links login="/login" signup="/signup" />}><CurrentPageLinks /></Suspense>;
}

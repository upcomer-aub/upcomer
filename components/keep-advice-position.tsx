"use client";

import { useEffect } from "react";

const KEY = "upcomer-advice-position";

// Keeps the page position when a student marks advice as helpful (US-40). Without JavaScript the action's redirect ends in
// #advice-<id>, so the browser lands on the post. With JavaScript, Next.js follows the redirect itself, drops the #, and
// scrolls to the top; so when a form marked data-keep-position is sent, this remembers where its post sat in the window,
// and after the page comes back puts the post at the same place again (even if the sort moved it). The page renders this
// with a new key on every render, so it runs once per visit. Nothing is sent anywhere; the position stays in this tab.
export function KeepAdvicePosition() {
  useEffect(() => {
    const remember = (event: SubmitEvent) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || !form.matches("[data-keep-position]")) return;
      const post = form.closest("article[id^='advice-']");
      if (post) sessionStorage.setItem(KEY, JSON.stringify({ id: post.id, top: post.getBoundingClientRect().top }));
    };
    document.addEventListener("submit", remember, true);

    let saved: { id?: unknown; top?: unknown } | null = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    } catch {
      saved = null;
    }
    sessionStorage.removeItem(KEY);
    let frame = 0;
    if (saved && typeof saved.id === "string" && typeof saved.top === "number") {
      const { id, top } = saved as { id: string; top: number };
      // After Next.js has finished its own scroll for the navigation.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          const post = document.getElementById(id);
          if (post) window.scrollTo({ top: window.scrollY + post.getBoundingClientRect().top - top, behavior: "instant" });
        });
      });
    }
    return () => {
      document.removeEventListener("submit", remember, true);
      cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}

"use client";

import { useReportWebVitals } from "next/web-vitals";

// Half of page loads report, decided once per load so a page's three numbers come together.
const SAMPLE_RATE = 0.5;
const sampled = Math.random() < SAMPLE_RATE;
const REPORTED = new Set(["LCP", "INP", "CLS"]);

// Defined once: a new function on every render would report twice.
function report({ name, value }: { name: string; value: number }) {
  if (!sampled || !REPORTED.has(name)) return;
  try {
    navigator.sendBeacon("/api/vitals", JSON.stringify({ metric: name, value, path: window.location.pathname }));
  } catch {
    // A page never fails because a number could not be sent.
  }
}

export function WebVitals() {
  useReportWebVitals(report);
  return null;
}

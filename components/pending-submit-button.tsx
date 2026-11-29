"use client";

import { useFormStatus } from "react-dom";

// Fix list L2: a submit button that, while its form is being sent, is disabled and says so in words, in its text and its
// accessible name (never by color alone), so a slow server never looks like nothing happened and a second click does
// not send the form again. Without JavaScript it is a plain enabled submit button with its usual label and name.
export function PendingSubmitButton({ className, label, ariaLabel, pendingLabel, pendingAriaLabel }: {
  className?: string; label: string; ariaLabel: string; pendingLabel: string; pendingAriaLabel: string;
}) {
  const { pending } = useFormStatus();
  return <button className={className} type="submit" disabled={pending} aria-label={pending ? pendingAriaLabel : ariaLabel}>{pending ? pendingLabel : label}</button>;
}

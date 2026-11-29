"use client";

import { startTransition, useActionState, type FormEvent, type ReactNode } from "react";
import { catalogErrorMessage } from "@/components/catalog-notice";
import type { CatalogEntity } from "@/lib/catalog-admin";
import type { CatalogFormState } from "@/lib/catalog-admin-actions";

// An add or edit form of the catalog (fix list I1). A refusal comes back as the action's state and shows in the form,
// without leaving the page, so every field keeps what was typed. With JavaScript the form is sent from onSubmit, so
// React does not reset the fields after the action either. A save still goes to the list with "Saved." Without
// JavaScript it is the same plain server-action form. The fields themselves stay server-rendered children.
export function CatalogForm({ action, entity, children }: {
  action: (previous: CatalogFormState, formData: FormData) => Promise<CatalogFormState>; entity: CatalogEntity; children: ReactNode;
}) {
  const [state, formAction] = useActionState(action, null);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  };
  return <form className="card form" action={formAction} onSubmit={submit}>
    {state?.error && <p className="notice error" role="alert">{catalogErrorMessage(entity, state.error, state.value)}</p>}
    {children}
  </form>;
}

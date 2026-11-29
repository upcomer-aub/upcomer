"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { saveCourse, saveFaculty, saveProfessor, saveTerm, type SaveResult } from "@/lib/catalog-admin";

const field = (formData: FormData, name: string) => String(formData.get(name) ?? "");

// The state of a catalog form (CatalogForm): null, or the reason of a refusal with the offending code or name.
export type CatalogFormState = { error: string; value?: string } | null;

// Success returns to the list. A refusal stays on the form (fix list I1): the reason comes back as the form's state, so the
// page is not reloaded and the fields keep what was typed. A record that no longer exists goes back to the list.
function finish(section: string, result: SaveResult): CatalogFormState {
  const list = `/admin/catalog/${section}`;
  if (result.ok) redirect(`${list}?saved=1`);
  if (result.error === "not_found") redirect(`${list}?error=not_found`);
  return { error: result.error, ...(result.value ? { value: result.value } : {}) };
}

export async function saveFacultyAction(_previous: CatalogFormState, formData: FormData): Promise<CatalogFormState> {
  await requireAdmin("/admin/catalog/faculties");
  const id = field(formData, "id");
  return finish("faculties", await saveFaculty({ id: id || undefined, code: field(formData, "code"), name: field(formData, "name") }));
}

export async function saveCourseAction(_previous: CatalogFormState, formData: FormData): Promise<CatalogFormState> {
  await requireAdmin("/admin/catalog/courses");
  const id = field(formData, "id");
  return finish("courses", await saveCourse({
    id: id || undefined, code: field(formData, "code"), name: field(formData, "name"), facultyId: field(formData, "facultyId"),
    professorIds: formData.getAll("professorIds").map(String),
  }));
}

export async function saveProfessorAction(_previous: CatalogFormState, formData: FormData): Promise<CatalogFormState> {
  await requireAdmin("/admin/catalog/professors");
  const id = field(formData, "id");
  return finish("professors", await saveProfessor({ id: id || undefined, name: field(formData, "name") }));
}

export async function saveTermAction(_previous: CatalogFormState, formData: FormData): Promise<CatalogFormState> {
  await requireAdmin("/admin/catalog/terms");
  const id = field(formData, "id");
  return finish("terms", await saveTerm({ id: id || undefined, name: field(formData, "name") }));
}

// Shared text cleaning (fix list T1). PostgreSQL refuses the null character (U+0000) in text, so a value that reaches
// Prisma with one fails with a 500 or a lost save. Every value read from a query string or a form goes through here first.
// No imports, so any module (server, client, middleware) can use it.

const NULL_CHARACTER = /\u0000/g;

// The text without null characters. Nothing else changes: trimming and validation stay with the caller.
export const cleanText = (value: string) => value.replace(NULL_CHARACTER, "");

// A form field as clean text; a missing field or an uploaded file gives "".
export function readString(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? cleanText(value) : "";
}

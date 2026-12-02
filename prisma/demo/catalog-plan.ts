// What `npm run db:seed-demo -- --catalog-only` adds to a database that may already hold data. Pure: it compares the
// demo catalog with what exists and returns what to ADD and what to SKIP. Existing records are reused as they are and
// never updated or deleted:
// - a faculty or course whose code exists, and a term whose name exists, is reused;
// - a professor whose name matches (trimmed, case and spacing ignored) is reused;
// - a course-professor link is added only when it is missing.

export type ExistingCatalog = {
  faculties: { id: string; code: string }[];
  terms: { id: string; name: string }[];
  courses: { id: string; code: string }[];
  professors: { id: string; name: string }[];
  links: { courseId: string; professorId: string }[];
};
export type DesiredCatalog = {
  faculties: { id: string; code: string; name: string }[];
  terms: { id: string; name: string }[];
  courses: { id: string; code: string; name: string; facultyCode: string }[];
  professors: { id: string; name: string }[];
  // In desired IDs; mapped to the reused records' IDs in the plan.
  links: { courseId: string; professorId: string }[];
};
type Skip = { key: string; existingId: string };
export type CatalogPlan = {
  faculties: { add: DesiredCatalog["faculties"]; skip: Skip[] };
  terms: { add: DesiredCatalog["terms"]; skip: Skip[] };
  courses: { add: { id: string; code: string; name: string; facultyId: string }[]; skip: Skip[] };
  professors: { add: DesiredCatalog["professors"]; skip: Skip[] };
  links: { add: { courseId: string; professorId: string }[]; skip: { courseId: string; professorId: string }[] };
  // Catalog professors that can't be added (their demo ID belongs to a professor with another name); their links are left out.
  blocked: { id: string; name: string }[];
};

export const normalizeCode = (code: string) => code.replace(/\s+/g, "").toUpperCase();
export const normalizeName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
export const normalizeTerm = (name: string) => name.trim().toLowerCase();

// First record per key, by ID, so the choice does not depend on query order.
function index<T extends { id: string }>(items: T[], key: (item: T) => string) {
  const map = new Map<string, T>();
  for (const item of [...items].sort((a, b) => a.id.localeCompare(b.id))) if (!map.has(key(item))) map.set(key(item), item);
  return map;
}

export function planCatalog(existing: ExistingCatalog, desired: DesiredCatalog): CatalogPlan {
  const plan: CatalogPlan = {
    faculties: { add: [], skip: [] }, terms: { add: [], skip: [] }, courses: { add: [], skip: [] },
    professors: { add: [], skip: [] }, links: { add: [], skip: [] }, blocked: [],
  };

  const facultyByCode = index(existing.faculties, faculty => normalizeCode(faculty.code));
  const facultyId = new Map<string, string>();
  for (const faculty of desired.faculties) {
    const found = facultyByCode.get(normalizeCode(faculty.code));
    if (found) plan.faculties.skip.push({ key: faculty.code, existingId: found.id });
    else plan.faculties.add.push(faculty);
    facultyId.set(normalizeCode(faculty.code), found?.id ?? faculty.id);
  }

  const termByName = index(existing.terms, term => normalizeTerm(term.name));
  for (const term of desired.terms) {
    const found = termByName.get(normalizeTerm(term.name));
    if (found) plan.terms.skip.push({ key: term.name, existingId: found.id });
    else plan.terms.add.push(term);
  }

  const courseByCode = index(existing.courses, course => normalizeCode(course.code));
  const courseIds = new Set(existing.courses.map(course => course.id));
  const courseId = new Map<string, string>();
  for (const course of desired.courses) {
    const found = courseByCode.get(normalizeCode(course.code));
    if (found) plan.courses.skip.push({ key: course.code, existingId: found.id });
    else if (courseIds.has(course.id)) throw new Error(`Course ID ${course.id} is used by a course with another code.`);
    else plan.courses.add.push({ id: course.id, code: course.code, name: course.name, facultyId: facultyId.get(normalizeCode(course.facultyCode))! });
    courseId.set(course.id, found?.id ?? course.id);
  }

  const professorByName = index(existing.professors, professor => normalizeName(professor.name));
  const professorIds = new Set(existing.professors.map(professor => professor.id));
  const professorId = new Map<string, string>();
  for (const professor of desired.professors) {
    const found = professorByName.get(normalizeName(professor.name));
    if (found) {
      plan.professors.skip.push({ key: professor.name, existingId: found.id });
      professorId.set(professor.id, found.id);
    } else if (professorIds.has(professor.id)) {
      plan.blocked.push(professor);
    } else {
      plan.professors.add.push(professor);
      professorId.set(professor.id, professor.id);
    }
  }

  const linked = new Set(existing.links.map(link => `${link.courseId}\u0000${link.professorId}`));
  for (const link of desired.links) {
    const professor = professorId.get(link.professorId);
    if (!professor) continue;
    const mapped = { courseId: courseId.get(link.courseId) ?? link.courseId, professorId: professor };
    const key = `${mapped.courseId}\u0000${mapped.professorId}`;
    if (linked.has(key)) plan.links.skip.push(mapped);
    else {
      plan.links.add.push(mapped);
      linked.add(key);
    }
  }
  return plan;
}

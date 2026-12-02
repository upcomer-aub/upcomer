import { describe, expect, it } from "vitest";
import { planCatalog, type DesiredCatalog, type ExistingCatalog } from "@/prisma/demo/catalog-plan";

const desired: DesiredCatalog = {
  faculties: [{ id: "demo-faculty-eng", code: "ENG", name: "Faculty of Engineering" }, { id: "demo-faculty-fas", code: "FAS", name: "Faculty of Arts and Sciences" }],
  terms: [{ id: "demo-term-fall", name: "Fall" }, { id: "demo-term-spring", name: "Spring" }],
  courses: [
    { id: "demo-course-eece210", code: "EECE210", name: "Electric Circuits", facultyCode: "ENG" },
    { id: "demo-course-cmps271", code: "CMPS271", name: "Principles of Software Engineering", facultyCode: "FAS" },
  ],
  professors: [{ id: "demo-prof-01", name: "Rana Haddad" }, { id: "demo-prof-moustafa-nouriddine", name: "Moustafa Nouriddine" }],
  links: [
    { courseId: "demo-course-eece210", professorId: "demo-prof-01" },
    { courseId: "demo-course-cmps271", professorId: "demo-prof-moustafa-nouriddine" },
  ],
};
const empty: ExistingCatalog = { faculties: [], terms: [], courses: [], professors: [], links: [] };

describe("catalog-only plan", () => {
  it("adds everything to an empty database", () => {
    const plan = planCatalog(empty, desired);
    expect(plan.faculties).toEqual({ add: desired.faculties, skip: [] });
    expect(plan.terms).toEqual({ add: desired.terms, skip: [] });
    expect(plan.courses.add).toEqual([
      { id: "demo-course-eece210", code: "EECE210", name: "Electric Circuits", facultyId: "demo-faculty-eng" },
      { id: "demo-course-cmps271", code: "CMPS271", name: "Principles of Software Engineering", facultyId: "demo-faculty-fas" },
    ]);
    expect(plan.professors).toEqual({ add: desired.professors, skip: [] });
    expect(plan.links).toEqual({ add: desired.links, skip: [] });
    expect(plan.blocked).toEqual([]);
  });

  it("reuses existing faculties, terms, and courses by code or name, and links to their IDs", () => {
    const plan = planCatalog({
      ...empty,
      faculties: [{ id: "real-fas", code: "fas" }],
      terms: [{ id: "real-fall", name: " fall " }],
      courses: [{ id: "real-cmps271", code: "CMPS 271" }],
    }, desired);
    expect(plan.faculties.add.map(faculty => faculty.code)).toEqual(["ENG"]);
    expect(plan.faculties.skip).toEqual([{ key: "FAS", existingId: "real-fas" }]);
    expect(plan.terms.add.map(term => term.name)).toEqual(["Spring"]);
    expect(plan.terms.skip).toEqual([{ key: "Fall", existingId: "real-fall" }]);
    expect(plan.courses.add.map(course => course.code)).toEqual(["EECE210"]);
    expect(plan.courses.skip).toEqual([{ key: "CMPS271", existingId: "real-cmps271" }]);
    expect(plan.links.add).toContainEqual({ courseId: "real-cmps271", professorId: "demo-prof-moustafa-nouriddine" });
  });

  it("new courses go under a reused faculty", () => {
    const plan = planCatalog({ ...empty, faculties: [{ id: "real-eng", code: "ENG" }] }, desired);
    expect(plan.courses.add.find(course => course.code === "EECE210")?.facultyId).toBe("real-eng");
  });

  it("reuses a professor with the same name, trimmed and in any case, and adds only missing links", () => {
    const plan = planCatalog({
      ...empty,
      courses: [{ id: "real-cmps271", code: "CMPS271" }],
      professors: [{ id: "real-moustafa-2", name: "MOUSTAFA  NOURIDDINE" }, { id: "real-moustafa", name: "  moustafa nouriddine " }],
      links: [{ courseId: "real-cmps271", professorId: "real-moustafa" }],
    }, desired);
    expect(plan.professors.add.map(professor => professor.name)).toEqual(["Rana Haddad"]);
    // The first match by ID is reused, so the choice is stable.
    expect(plan.professors.skip).toEqual([{ key: "Moustafa Nouriddine", existingId: "real-moustafa" }]);
    expect(plan.links.skip).toEqual([{ courseId: "real-cmps271", professorId: "real-moustafa" }]);
    expect(plan.links.add).toEqual([{ courseId: "demo-course-eece210", professorId: "demo-prof-01" }]);
  });

  it("a second run finds nothing to add", () => {
    const first = planCatalog(empty, desired);
    const after: ExistingCatalog = {
      faculties: first.faculties.add, terms: first.terms.add, courses: first.courses.add, professors: first.professors.add, links: first.links.add,
    };
    const second = planCatalog(after, desired);
    for (const part of [second.faculties, second.terms, second.courses, second.professors, second.links]) expect(part.add).toEqual([]);
    expect(second.links.skip).toHaveLength(desired.links.length);
  });

  it("never takes over a demo ID held by a professor with another name, and adds no link for it", () => {
    const plan = planCatalog({ ...empty, professors: [{ id: "demo-prof-01", name: "Someone Else" }] }, desired);
    expect(plan.professors.add.map(professor => professor.id)).toEqual(["demo-prof-moustafa-nouriddine"]);
    expect(plan.blocked).toEqual([{ id: "demo-prof-01", name: "Rana Haddad" }]);
    expect(plan.links.add).toEqual([{ courseId: "demo-course-cmps271", professorId: "demo-prof-moustafa-nouriddine" }]);
  });

  it("refuses when a demo course ID already belongs to a course with another code", () => {
    expect(() => planCatalog({ ...empty, courses: [{ id: "demo-course-eece210", code: "EECE999" }] }, desired)).toThrow(/another code/);
  });
});

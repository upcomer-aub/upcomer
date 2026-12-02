import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, findFaculties, findProfessors, logError } = vi.hoisted(() => ({
  findMany: vi.fn(), findFaculties: vi.fn(), findProfessors: vi.fn(), logError: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: { course: { findMany }, faculty: { findMany: findFaculties }, professor: { findMany: findProfessors } } }));
vi.mock("@/lib/logger", () => ({ logError }));
import { COURSES_PER_PAGE, getCatalogCourses, getCatalogFilterOptions, paginateCourses, rankCourses } from "@/lib/catalog";

beforeEach(() => { findMany.mockReset(); findFaculties.mockReset(); findProfessors.mockReset(); logError.mockReset(); });

describe("catalog service", () => {
  it("returns every course with its faculty and professors, ordered by code", async () => {
    findMany.mockResolvedValue([{ id: "course-a" }, { id: "course-b" }]);
    expect(await getCatalogCourses()).toEqual([{ id: "course-a" }, { id: "course-b" }]);
    expect(findMany).toHaveBeenCalledWith({
      where: {},
      include: { faculty: true, professors: { include: { professor: true } } },
      orderBy: { code: "asc" },
    });
  });
  it.each(["", "   "])("does not filter when the search is %j", async query => {
    findMany.mockResolvedValue([]);
    await getCatalogCourses({ query, facultyId: "", professorId: "" });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
  });
  it("returns an empty list when there are no courses", async () => {
    findMany.mockResolvedValue([]);
    expect(await getCatalogCourses()).toEqual([]);
  });
  it("logs and rethrows a failed query", async () => {
    const error = new Error("connection refused");
    error.name = "PrismaClientInitializationError";
    findMany.mockRejectedValue(error);
    await expect(getCatalogCourses()).rejects.toBe(error);
    expect(logError).toHaveBeenCalledWith("course_catalog_retrieval_failed", { errorType: "PrismaClientInitializationError" });
  });
});

describe("catalog search", () => {
  it("matches the code with and without spaces, and the name, ignoring case", async () => {
    findMany.mockResolvedValue([]);
    await getCatalogCourses({ query: " eece 350 " });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [
        { code: { contains: "eece 350", mode: "insensitive" } },
        { code: { contains: "eece350", mode: "insensitive" } },
        { name: { contains: "eece 350", mode: "insensitive" } },
      ] },
    }));
  });
  it.each([
    ["%", "\\%", "\\%"],
    ["_", "\\_", "\\_"],
    ["\\", "\\\\", "\\\\"],
    ["100% c_s \\ 1", "100\\% c\\_s \\\\ 1", "100\\%c\\_s\\\\1"],
  ])("matches %j literally instead of as a wildcard", async (query, spaced, compact) => {
    findMany.mockResolvedValue([]);
    await getCatalogCourses({ query });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [
        { code: { contains: spaced, mode: "insensitive" } },
        { code: { contains: compact, mode: "insensitive" } },
        { name: { contains: spaced, mode: "insensitive" } },
      ] },
    }));
  });
  it("ranks a search with wildcard characters by the text as typed", async () => {
    findMany.mockResolvedValue([{ code: "A_100" }, { code: "A_1" }]);
    expect((await getCatalogCourses({ query: "a_1" })).map(course => course.code)).toEqual(["A_1", "A_100"]);
  });
  it("returns the exact code match first", async () => {
    findMany.mockResolvedValue([{ code: "EECE3501" }, { code: "MECH350" }, { code: "EECE350" }]);
    expect((await getCatalogCourses({ query: "eece 350" })).map(course => course.code)).toEqual(["EECE350", "EECE3501", "MECH350"]);
  });
  it("logs a failed search without the search text and rethrows", async () => {
    const error = new Error("timeout");
    error.name = "PrismaClientKnownRequestError";
    findMany.mockRejectedValue(error);
    await expect(getCatalogCourses({ query: "networks" })).rejects.toBe(error);
    expect(logError).toHaveBeenCalledWith("course_search_failed", { errorType: "PrismaClientKnownRequestError" });
  });
});

describe("catalog filters", () => {
  const search = { OR: [
    { code: { contains: "eece", mode: "insensitive" } },
    { code: { contains: "eece", mode: "insensitive" } },
    { name: { contains: "eece", mode: "insensitive" } },
  ] };

  it("filters by faculty", async () => {
    findMany.mockResolvedValue([]);
    await getCatalogCourses({ facultyId: "faculty-eng" });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { facultyId: "faculty-eng" } }));
  });
  it("filters by professor through the course's professors", async () => {
    findMany.mockResolvedValue([]);
    await getCatalogCourses({ professorId: "prof-a" });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { professors: { some: { professorId: "prof-a" } } } }));
  });
  it("combines the search text with both filters", async () => {
    findMany.mockResolvedValue([]);
    await getCatalogCourses({ query: "eece", facultyId: "faculty-eng", professorId: "prof-a" });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { ...search, facultyId: "faculty-eng", professors: { some: { professorId: "prof-a" } } },
    }));
  });
  it("logs a failed filtered query with the filter IDs and rethrows", async () => {
    const error = new Error("timeout");
    error.name = "PrismaClientKnownRequestError";
    findMany.mockRejectedValue(error);
    await expect(getCatalogCourses({ facultyId: "faculty-eng" })).rejects.toBe(error);
    expect(logError).toHaveBeenCalledWith("course_search_failed", { facultyId: "faculty-eng", professorId: undefined, errorType: "PrismaClientKnownRequestError" });
  });
});

describe("catalog ranking", () => {
  const courses = [{ code: "CMPS2140" }, { code: "MATH214" }, { code: "CMPS 214" }, { code: "CMPS211" }];
  it.each([
    ["CMPS 214", ["CMPS 214", "CMPS2140", "MATH214", "CMPS211"]],
    ["cmps214", ["CMPS 214", "CMPS2140", "MATH214", "CMPS211"]],
    ["cmps", ["CMPS2140", "CMPS 214", "CMPS211", "MATH214"]],
    ["214", ["CMPS2140", "MATH214", "CMPS 214", "CMPS211"]],
  ])("ranks courses for %j", (query, expected) => {
    expect(rankCourses(courses, query).map(course => course.code)).toEqual(expected);
  });
  it("does not change the list it is given", () => {
    const original = [...courses];
    rankCourses(courses, "CMPS 214");
    expect(courses).toEqual(original);
  });
});

describe("catalog pagination", () => {
  const courses = Array.from({ length: 45 }, (_, index) => ({ id: `course-${index + 1}` }));

  it("splits courses into pages without skipping or repeating any", () => {
    const pages = ["1", "2", "3"].map(page => paginateCourses(courses, page));
    expect(pages.map(result => result.courses.length)).toEqual([20, 20, 5]);
    expect(pages.flatMap(result => result.courses)).toEqual(courses);
    expect(pages.map(result => result.totalPages)).toEqual([3, 3, 3]);
  });
  it("shows 20 courses per page", () => {
    expect(COURSES_PER_PAGE).toBe(20);
    expect(paginateCourses(courses).courses).toEqual(courses.slice(0, 20));
  });
  it.each([
    [undefined, 1], ["abc", 1], ["0", 1], ["-2", 1], ["1.5", 1], ["99", 3], ["3", 3],
  ])("treats page %s as page %i", (requested, expected) => {
    expect(paginateCourses(courses, requested).page).toBe(expected);
  });
  it("has one empty page when there are no courses", () => {
    expect(paginateCourses([], "4")).toEqual({ courses: [], page: 1, totalPages: 1 });
  });
});

describe("catalog filter options", () => {
  it("returns faculties and professors by name with only their ID and name", async () => {
    findFaculties.mockResolvedValue([{ id: "faculty-fas", name: "Faculty of Arts and Sciences" }, { id: "faculty-eng", name: "Faculty of Engineering" }]);
    findProfessors.mockResolvedValue([{ id: "prof-a", name: "Professor A" }]);
    expect(await getCatalogFilterOptions()).toEqual({
      faculties: [{ id: "faculty-fas", name: "Faculty of Arts and Sciences" }, { id: "faculty-eng", name: "Faculty of Engineering" }],
      professors: [{ id: "prof-a", name: "Professor A" }],
    });
    expect(findFaculties).toHaveBeenCalledWith({ select: { id: true, name: true }, orderBy: { name: "asc" } });
    expect(findProfessors).toHaveBeenCalledWith({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  });
  it("returns empty lists when there are no faculties or professors", async () => {
    findFaculties.mockResolvedValue([]);
    findProfessors.mockResolvedValue([]);
    expect(await getCatalogFilterOptions()).toEqual({ faculties: [], professors: [] });
  });
  it.each([
    ["faculties", findFaculties, findProfessors],
    ["professors", findProfessors, findFaculties],
  ])("logs and rethrows when loading %s fails", async (_name, failing, working) => {
    const error = new Error("connection refused");
    error.name = "PrismaClientInitializationError";
    failing.mockRejectedValue(error);
    working.mockResolvedValue([]);
    await expect(getCatalogFilterOptions()).rejects.toBe(error);
    expect(logError).toHaveBeenCalledWith("catalog_filter_options_retrieval_failed", { errorType: "PrismaClientInitializationError" }, expect.any(Error));
  });
});

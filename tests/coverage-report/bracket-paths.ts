// Vitest 3.2 asks Vite for a file no test loads by its URL path, where "[courseId]" is written "%5BcourseId%5D". Vite does
// not find that, so the file was silently left out of the coverage instead of counting as 0%. This turns the name back.
export const bracketPaths = () => ({
  name: "coverage-bracket-paths",
  enforce: "pre" as const,
  resolveId: (id: string) => (/%5B|%5D/i.test(id) ? decodeURIComponent(id) : undefined),
});

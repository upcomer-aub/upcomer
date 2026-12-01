import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { leastTested, merge, percent, relativePaths, report, type CoverageMap, type CoverageReport, type Totals } from "./merge";

// Coverage of the unit and integration suites, separately and combined, per layer and per feature.
//   npm run coverage:summary        reads coverage/unit and coverage/integration (npm run test:coverage, test:integration:coverage)
// Writes coverage/summary.json and, on GitHub Actions, the job summary.

const read = async (suite: string): Promise<CoverageMap> =>
  relativePaths(JSON.parse(await readFile(path.join("coverage", suite, "coverage-final.json"), "utf8")) as CoverageMap, process.env.COVERAGE_ROOT ?? process.cwd());

const cells = (totals: Totals) => [totals.lines, totals.branches, totals.functions, totals.statements].map(item => `${percent(item)}%`).join(" | ");
const HEAD = "| Lines | Branches | Functions | Statements |\n| --- | --- | --- | --- | --- |";
const table = (first: string, rows: [string, Totals][]) => [`| ${first} ${HEAD}`, ...rows.map(([name, totals]) => `| ${name} | ${cells(totals)} |`)].join("\n");
const sorted = (rows: Record<string, Totals>) => Object.entries(rows).sort(([a], [b]) => a.localeCompare(b));

async function main() {
  const [unit, integration] = await Promise.all([read("unit"), read("integration")]);
  const { merged, mismatched, onlyInOne } = merge(unit, integration);
  // A suite that failed to map some files would make the combined number wrong, so then it is left out.
  const clean = mismatched.length === 0 && onlyInOne.length === 0;
  const suites: Record<string, CoverageReport> = { unit: report(unit), integration: report(integration), ...(clean ? { combined: report(merged) } : {}) };
  const widest = suites.combined ?? suites.unit;
  const result = {
    commit: process.env.COVERAGE_COMMIT || process.env.GITHUB_SHA || "unknown", measuredAt: new Date().toISOString(), files: Object.keys(unit).length,
    combinedIsClean: clean, mismatched, onlyInOne, suites, leastTested: leastTested(clean ? merged : unit, 60),
  };
  await mkdir("coverage", { recursive: true });
  await writeFile("coverage/summary.json", `${JSON.stringify(result, null, 2)}\n`);
  const text = [
    `## Test coverage (${result.files} files)`,
    table("Suite", Object.entries(suites).map(([name, item]) => [name, item.total])),
    clean ? "" : `Combined is left out: ${mismatched.length} files are mapped differently by the two suites and ${onlyInOne.length} are in only one.`,
    `### By layer (${suites.combined ? "combined" : "unit"})`, table("Layer", sorted(widest.layers)),
    `### By feature (${suites.combined ? "combined" : "unit"})`, table("Feature", sorted(widest.areas)),
    "### Most untested statements", "| File | Feature | Untested statements |\n| --- | --- | --- |",
    ...result.leastTested.slice(0, 20).map(item => `| \`${item.file}\` | ${item.area} | ${item.uncoveredStatements} of ${item.statements} |`),
  ].filter(Boolean);
  // A blank line between blocks, none inside a table.
  const markdown = text.reduce((all, block) => `${all}${all && block.startsWith("| `") ? "\n" : "\n\n"}${block}`, "").trim();
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

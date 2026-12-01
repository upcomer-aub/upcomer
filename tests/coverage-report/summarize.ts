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
  const { merged, differing, onlyInOne } = merge(unit, integration);
  // Combined is left out when a file is in one suite only, or when the suites disagree on more than 0.1% of the places.
  const combined = report(merged);
  const places = combined.total.statements.total + combined.total.functions.total + combined.total.branches.total;
  const differences = Object.values(differing).reduce((sum, count) => sum + count, 0);
  const clean = onlyInOne.length === 0 && differences <= places / 1000;
  const suites: Record<string, CoverageReport> = { unit: report(unit), integration: report(integration), ...(clean ? { combined } : {}) };
  const widest = suites.combined ?? suites.unit;
  const result = {
    commit: process.env.COVERAGE_COMMIT || process.env.GITHUB_SHA || "unknown", measuredAt: new Date().toISOString(), files: Object.keys(unit).length,
    combinedIsClean: clean, differing, differences, places, onlyInOne, suites, leastTested: leastTested(clean ? merged : unit, 60),
  };
  await mkdir("coverage", { recursive: true });
  await writeFile("coverage/summary.json", `${JSON.stringify(result, null, 2)}\n`);
  const text = [
    `## Test coverage (${result.files} files)`,
    table("Suite", Object.entries(suites).map(([name, item]) => [name, item.total])),
    `The suites map ${differences} of ${places} places differently, in ${Object.keys(differing).length} files; ${onlyInOne.length} files are in one suite only. ${clean ? "Combined counts a place run by either suite." : "Combined is left out."}`,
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

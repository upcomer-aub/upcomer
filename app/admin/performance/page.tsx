import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { PerformanceChart } from "@/components/performance-chart";
import styles from "@/components/performance.module.css";
import { requireAdmin } from "@/lib/auth";
import { ACTIVE_MINUTES, getPerformance, PERFORMANCE_RANGES, TARGETS, VITAL_TARGETS, type PerformanceRange } from "@/lib/metrics/report";
import { breakingPoint, getResults, type Totals } from "@/lib/metrics/results";

export const dynamic = "force-dynamic";

const REFRESH_SECONDS = 30;
const END_TO_END_P95_MS = 1000;
const RANGE_LABELS: Record<PerformanceRange, string> = { "1h": "Last hour", "24h": "Last 24 hours" };
const ms = (value: number) => (value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`);
// Rounded down, so a miss is never shown as 100%.
const percent = (value: number, digits = 1) => `${(Math.floor(value * 100 * 10 ** digits + 1e-9) / 10 ** digits).toFixed(digits)}%`;
const share = ({ covered, total }: { covered: number; total: number }) => (total ? percent(covered / total) : "n/a");
const clock = (time: number) => new Date(time).toISOString().slice(11, 16);
const day = (text: string) => text.slice(0, 10);
const seconds = (value: number | null) => (value === null ? "not seen" : `${Math.round(value)} s`);
const vital = (metric: string, value: number) => (metric === "CLS" ? value.toFixed(3) : ms(value));

function Tile({ label, value, target, met }: { label: string; value: string; target?: string; met?: boolean | null }) {
  return <div className={styles.tile}><dt>{label}</dt><dd><span className={styles.value}>{value}</span>
    {target && <span className="muted">Target {target}{met === undefined || met === null ? "" : met ? " · met" : " · missed"}</span>}</dd></div>;
}

const coverageCells = (totals: Totals) => <><td>{share(totals.lines)}</td><td>{share(totals.branches)}</td><td>{share(totals.functions)}</td><td>{share(totals.statements)}</td></>;

export default async function PerformancePage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  await requireAdmin("/admin/performance");
  const asked = (await searchParams).range;
  const range: PerformanceRange = asked && Object.hasOwn(PERFORMANCE_RANGES, asked) ? (asked as PerformanceRange) : "1h";
  const [data, results] = await Promise.all([getPerformance(range), getResults()]);
  const labels = data.timeline.map(point => clock(point.time));
  const { coverage, reliability, loads } = results;

  return <><AutoRefresh seconds={REFRESH_SECONDS} /><Link className="back" href="/admin">← Back to admin</Link><span className="eyebrow">Admin</span><h1>Performance</h1>
    <p className="muted">How fast and how reliable Upcomer is. This page updates every {REFRESH_SECONDS} seconds; times are UTC. Response times here are measured inside the server and leave the network out.</p>
    <nav className="catalog-links" aria-label="Time range">{(Object.keys(PERFORMANCE_RANGES) as PerformanceRange[]).map(item =>
      <Link key={item} href={`/admin/performance?range=${item}`} aria-current={item === range ? "page" : undefined}>{RANGE_LABELS[item]}</Link>)}</nav>

    <h2>Now</h2>
    <dl className={styles.tiles} data-testid="performance-tiles">
      <Tile label={`Students active in the last ${ACTIVE_MINUTES} minutes`} value={String(data.activeUsers)} />
      <Tile label="Available, last 24 hours" value={data.day ? percent(data.day.value, 2) : "no data"} target={`≥ ${percent(TARGETS.availability, 0)}`} met={data.day ? data.day.value >= TARGETS.availability : null} />
      <Tile label="Available, last 7 days" value={data.week ? percent(data.week.value, 2) : "no data"} target={`≥ ${percent(TARGETS.availability, 0)}`} met={data.week ? data.week.value >= TARGETS.availability : null} />
      <Tile label={`Page p95, ${RANGE_LABELS[range].toLowerCase()}`} value={data.pages.count ? ms(data.pages.p95) : "no data"} target={`< ${TARGETS.pageP95Ms} ms`} met={data.pages.count ? data.pages.p95 < TARGETS.pageP95Ms : null} />
      <Tile label="Failed requests" value={data.all.count ? percent(data.all.errorRate, 2) : "no data"} target={`< ${percent(TARGETS.errorRate, 0)}`} met={data.all.count ? data.all.errorRate < TARGETS.errorRate : null} />
      <Tile label="Requests per minute" value={data.all.perMinute.toFixed(1)} />
    </dl>
    <p className="muted">p95 means 95 of every 100 pages were answered within that time. Availability counts a minute without a passing check, or without any check, as down.</p>
    {data.failures.length > 0 && <p className="notice error">Latest failed checks: {data.failures.map(check => `${check.minute.toISOString().slice(0, 16).replace("T", " ")} (${check.failed ?? "unknown"})`).join(", ")}.</p>}

    <h2>{RANGE_LABELS[range]}</h2>
    <PerformanceChart title="Page response time (ms)" unit="ms" labels={labels} target={{ value: TARGETS.pageP95Ms, label: "p95 target" }} series={[
      { name: "p50 (typical)", values: data.timeline.map(point => point.p50) },
      { name: "p95 (slow)", values: data.timeline.map(point => point.p95) },
      { name: "p99 (slowest)", values: data.timeline.map(point => point.p99) },
    ]} />
    <PerformanceChart title="Requests per minute" unit="requests" labels={labels} series={[{ name: "Requests per minute", values: data.timeline.map(point => point.perMinute) }]} />
    <PerformanceChart title="Failed requests (%)" unit="%" labels={labels} target={{ value: TARGETS.errorRate * 100, label: "target" }} series={[{ name: "Failed requests", values: data.timeline.map(point => point.errorPercent) }]} />

    <h2>Slowest routes</h2>
    <p className="muted">GET is a page opened directly, NAV a page opened by a link inside the app, POST a form. Percentiles are rounded up to a bucket edge.</p>
    {data.routes.length
      ? <table className="log-table" data-testid="slow-routes"><thead><tr><th>Route</th><th>Requests</th><th>p50</th><th>p95</th><th>p99</th><th>Failed</th></tr></thead>
        <tbody>{data.routes.map(item => <tr key={item.route}><td>{item.route}</td><td>{item.count}</td><td>{ms(item.p50)}</td><td>{ms(item.p95)}</td><td>{ms(item.p99)}</td><td>{item.errors}</td></tr>)}</tbody></table>
      : <p className="card muted">No requests in this range yet.</p>}

    <h2>Slowest database queries</h2>
    <p className="muted">Queries of {TARGETS.slowQueryMs} ms or more, by operation and table. Values are never recorded.</p>
    {data.slowQueries.length
      ? <table className="log-table"><thead><tr><th>Operation</th><th>Table</th><th>Times</th><th>Average</th><th>Slowest</th></tr></thead>
        <tbody>{data.slowQueries.map(item => <tr key={`${item.operation}-${item.table}`}><td>{item.operation}</td><td>{item.table}</td><td>{item.count}</td><td>{ms(item.totalMs / Math.max(1, item.count))}</td><td>{ms(item.maxMs)}</td></tr>)}</tbody></table>
      : <p className="card muted">No slow queries in this range.</p>}

    <h2>Page experience, last 7 days</h2>
    <p className="muted">From half of visitors&apos; page loads; 75 of every 100 were at least this good. Good is LCP ≤ 2.5 s (main content shown), INP ≤ 200 ms (reacts to a click), CLS ≤ 0.1 (does not jump).</p>
    {data.vitals.length
      ? <table className="log-table"><thead><tr><th>Page</th><th>LCP</th><th>INP</th><th>CLS</th></tr></thead>
        <tbody>{data.vitals.map(item => <tr key={item.page}><td>{item.page}</td>{item.metrics.map(({ metric, p75, samples }) =>
          <td key={metric}>{p75 === null ? "no data" : `${vital(metric, p75)} · ${p75 <= VITAL_TARGETS[metric] ? "good" : "not good"} (${samples})`}</td>)}</tr>)}</tbody></table>
      : <p className="card muted">No reports yet.</p>}

    <h2>Load tests</h2>
    <p className="muted">Run against a separate environment, never the live site. End to end, network included; targets are p95 under {ms(END_TO_END_P95_MS)} and under {percent(TARGETS.errorRate, 0)} errors at normal load.</p>
    {loads.length ? loads.map(load => {
      const point = breakingPoint(load.steps, END_TO_END_P95_MS, TARGETS.errorRate);
      return <section key={load.name}><h3>{load.name}, {day(load.measuredAt)}</h3>
        <p>{point.broke === null ? `Every step met the targets, up to ${point.supported} students at once.` : `Up to ${point.supported} students at once met the targets; ${point.broke} did not.`} Normal load is {load.normalUsers}. {load.coldMs === null ? "" : `The first request took ${ms(load.coldMs)}. `}{load.note}</p>
        <table className="log-table"><thead><tr><th>Students at once</th><th>Requests per second</th><th>p50</th><th>p95</th><th>p99</th><th>Errors</th></tr></thead>
          <tbody>{load.steps.map(step => <tr key={step.users}><td>{step.users}</td><td>{step.perSecond.toFixed(1)}</td><td>{ms(step.p50)}</td><td>{ms(step.p95)}</td><td>{ms(step.p99)}</td><td>{percent(step.errorRate, 2)}</td></tr>)}</tbody></table></section>;
    }) : <p className="card muted">Not measured yet.</p>}

    <h2>Reliability</h2>
    {reliability ? <>
      <p className="muted">Failures caused on purpose in the test environment, {day(reliability.measuredAt)}.</p>
      <table className="log-table"><thead><tr><th>Experiment</th><th>Time to detect</th><th>Time to recover</th><th>Available during it</th><th>Failed probes</th></tr></thead>
        <tbody>{reliability.experiments.map(item => <tr key={item.name}><td>{item.name}<br /><span className="muted">{item.note}</span></td><td>{seconds(item.detectSeconds)}</td><td>{seconds(item.recoverSeconds)}</td><td>{percent(item.availability)}</td><td>{item.errors}</td></tr>)}</tbody></table>
      {reliability.soak && <p>Soak test, {reliability.soak.minutes} minutes at {reliability.soak.users} students: {reliability.soak.note}</p>}
    </> : <p className="card muted">Not measured yet.</p>}

    <h2>Test coverage</h2>
    {coverage ? <>
      <p className="muted">The share of code the automated tests run, {day(coverage.measuredAt)}, commit {coverage.commit.slice(0, 7)}, {coverage.files} files.</p>
      <table className="log-table"><thead><tr><th>Tests</th><th>Lines</th><th>Branches</th><th>Functions</th><th>Statements</th></tr></thead>
        <tbody>{Object.entries(coverage.suites).map(([name, suite]) => <tr key={name}><td>{name}</td>{coverageCells(suite.total)}</tr>)}</tbody></table>
      <table className="log-table"><thead><tr><th>Feature ({coverage.suites.combined ? "combined" : "unit"})</th><th>Lines</th><th>Branches</th><th>Functions</th><th>Statements</th></tr></thead>
        <tbody>{Object.entries((coverage.suites.combined ?? coverage.suites.unit).areas).sort(([a], [b]) => a.localeCompare(b)).map(([name, totals]) => <tr key={name}><td>{name}</td>{coverageCells(totals)}</tr>)}</tbody></table>
    </> : <p className="card muted">Not measured yet.</p>}
  </>;
}

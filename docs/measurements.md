# Measurements: definitions

Owner: Mohammed Al-Haiqi (Task 4). What each number means, how it is computed, where it comes from, and its target. Targets were confirmed on 2026-12-01.

**Status:** this file defines the measurements. Sections marked *planned* describe collection that is not built yet.

## Targets

| Metric | Plain meaning | How it is computed | Source | Target |
| --- | --- | --- | --- | --- |
| Availability | How often Upcomer was working | Minutes with a passing health check ÷ minutes that should have had one, over 24 h and 7 d | Health-check records (planned); uptime monitor (Task 3) | ≥ 99% |
| Server-side response time p50 / p95 / p99 | How long the server takes to answer: typical, slow, slowest | Nearest-rank percentile of request duration, per route template | In-app timing (planned) | Page p95 < 500 ms |
| End-to-end response time p50 / p95 / p99 | How long a visitor waits for the HTML, network included | Nearest-rank percentile of JMeter elapsed time, per step and page | JMeter on a GitHub Actions runner | Page p95 < 1 s at normal load |
| Cold first request | The wait when the server has been idle or has just started | The first request of a run, reported alone and left out of steady-state percentiles | JMeter / probe | Report only |
| Throughput | Requests handled per second | Requests ÷ seconds | In-app counts (planned); JMeter | Report only |
| Error rate | Share of requests that failed | In-app: 5xx and thrown errors ÷ requests. JMeter: any failed assertion (wrong status or wrong page) or timeout ÷ samples | In-app (planned); JMeter | < 1% at normal load |
| Active users now | Signed-in students using Upcomer right now | Distinct users with a request in the last 5 minutes | Session activity (planned) | Report only |
| Max concurrent users | How many students can use it at once before it gets too slow | The largest step where end-to-end p95 and error rate still meet their targets, and the first step where one does not | JMeter step test | Report the breaking point |
| Slowest DB queries | Where the database is slow | Queries over 200 ms, grouped by SQL operation and table | Prisma query events (planned) | Top 5, each with a fix idea |
| Page experience | How the page feels in a real browser | 75th percentile of LCP, INP and CLS per page | Web Vitals (planned) | "Good": LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 |

**Normal load is 50 virtual users with think time** (confirmed). Assumption: one large course of about 300 students the night before an exam, with about 1 in 6 active at once (300 ÷ 6 = 50). It is an estimate, not a measurement of real usage. 100 and 200 users are stress levels: they are reported, and the targets are not expected to hold there.

## Rules used everywhere

- **Percentiles** use one shared, unit-tested nearest-rank function: sort the values and take the value at position ⌈p × n⌉. p95 = 800 ms means 95% of requests took 800 ms or less.
- **Merging minutes.** Percentiles cannot be averaged. Each minute row also keeps a histogram; a longer range adds the histograms, so its percentiles are exact only to the width of a bucket.
- **Two response times.** Server-side time excludes the network. End-to-end time includes it, so it is always the larger one. They have separate targets and are never mixed in one chart line.
- **Cold and warm.** On 2026-12-01 one request to the live home page took 1.65 s. One sample says nothing about steady state, so cold requests are reported separately.
- **Availability.** A minute with no health record counts as down: when the app or its database is down, nothing can be recorded, and skipping those minutes would hide the outage. The app cannot see network or edge failures; the uptime monitor can.
- **Privacy.** No request bodies, query strings, emails, or SQL parameter values are stored.

## Where the measurements run

| | Live demo | `perf` environment | Load generator |
| --- | --- | --- | --- |
| Host | Railway | Railway, same project, own environment | GitHub Actions runner |
| Region | `iad` (US East) | `iad` (to be created) | Recorded in each summary |
| Database | Railway Postgres 18, same project | Its own Railway Postgres, in `iad`; must also be 18 | n/a |

Load tests run only against `perf`, never against the live demo or its database. The live database is Railway Postgres, not Neon; `PERFORMANCE_RELIABILITY_REPORT.md` on the unmerged branch `performance-reliability-sprint-5` says otherwise and is wrong on that point.

The Postgres versions differ: live is 18 and `perf` must be 18, while the CI test database is 16 and stays so for now. CI therefore does not test the version that runs live.

## Existing tools this builds on

| Tool | What it already does |
| --- | --- |
| `tests/availability/metrics.ts` | Pure, unit-tested functions: nearest-rank `percentile`, `classify` (timeout, 5xx, wrong content, slow), per-API `summarize`, `capacity` (highest passing user count), `degradation`, `lowerBound95` |
| `tests/availability/run.ts` (`npm run availability`) | Weighted student mix against a local production build at 1, 10, 25, 50, 100 users; also CPU, memory, database connections, and recovery time |
| `tests/load/run.ts` (`npm run load -- <scenario>`) | autocannon against one endpoint of a local production build, in steps, with the server's `operation_timed` log lines; target p99 ≤ 1 s |
| `tests/reliability/client.ts` | HTTP client with cookies and server-action IDs |
| `lib/timing.ts` | `timed()`: one log line per timed operation, `slow_operation` above 1 s |

The two runners always start their own server on `127.0.0.1:3000`, so they cannot measure `perf` as they are.

## Test coverage

Coverage is the share of code that the automated tests run. It shows code no test reaches; it does not show that a test checks the right thing.

- **Collected by** the unit tests (`npm run test:coverage`) and the integration tests on CI's Postgres (`npm run test:integration:coverage`), with `@vitest/coverage-v8`. `npm run coverage:summary` reports lines, branches, functions and statements per suite, per layer and per feature (`tests/coverage-report/areas.ts`). CI writes the table to the job summary and keeps the HTML reports as artifacts.
- **Combined** means run by either suite. The suites compile a file slightly differently, so hits are added place by place; a place only one suite mapped keeps that suite's hits. Combined is published only when every file is in both suites and they disagree on at most 0.1% of the places; the report says how many.
- **Included:** `lib/`, `app/`, `components/`, `middleware.ts`, `instrumentation.ts` (`.ts` and `.tsx`). A file no test loads counts as 0%.
- **Excluded:** type declarations (`*.d.ts`), the generated Prisma client, configuration files, tests, `prisma/` (schema, seeds), `scripts/`, `eval/`, `perf/`, CSS and fonts.
- **E2E tests** are not instrumented. They are reported as a table of features and the Playwright specs that exercise them.

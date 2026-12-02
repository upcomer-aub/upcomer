# Upcomer measurements: summary (Task 4)

Owner: Mohammed Al-Haiqi. As of 2026-12-02. Measured on the `perf` environment (Railway, region iad, 2 vCPUs, Postgres 18), a copy of the app with fake data only; load generated from GitHub Actions runners with JMeter. Details and method are in `docs/measurements.md`; raw results are in `perf/results/`.

**Headline: Upcomer serves 550 concurrent students with page p95 under 1 s (566 ms) and 0% errors. At 600 students page p95 reaches 1,381 ms. Server CPU is what runs out first.**

## 1. Concurrency: how many students at once

| Measure | Result |
| --- | --- |
| Max concurrent students (N) | **550** |
| First failing step | 600 students: page p95 1,381 ms (target < 1 s) |
| 550 students (N) | 173 req/s; p50 57 ms, p95 566 ms, p99 2,342 ms; 0% errors; load-generator CPU at most 19% |
| 500 students | p95 310 ms, 0% errors, load-generator CPU at most 18% |
| What ran out first | Server CPU: peak 2.20 of 2 vCPUs |
| Server memory at the peak | 0.43 GB (not the limit) |
| Test accounts | 3,000 seeded; one per simulated student |
| Think time | 3 s ± 1 s before each request |

## 2. Full step test (10 → 200 students, 3 min per step)

End-to-end times, from the GitHub runner to perf.

| Students | Requests | Req/s | p50 | p95 | p99 | Errors |
| --- | --- | --- | --- | --- | --- | --- |
| 10 | 587 | 3.2 | 111 ms | 136 ms | 193 ms | 0.00% |
| 25 | 1,512 | 7.7 | 113 ms | 154 ms | 207 ms | 0.00% |
| 50 (normal load) | 3,013 | 14.9 | 109 ms | 163 ms | 207 ms | 0.00% |
| 100 | 6,007 | 29.8 | 110 ms | 168 ms | 216 ms | 0.00% |
| 200 | 11,929 | 58.4 | 113 ms | 227 ms | 692 ms | 0.00% |

Railway's view of the same run:

| Measure | Result |
| --- | --- |
| Total requests | 23,831 (23,048 pages and saves + 770 login requests + about 13 setup checks) |
| Errors | 0 (no 5xx, no 4xx) |
| Worst p95 in any one minute | 267 ms, during the 200-student ramp |
| Login page p95 at 200 students | 745 ms (200 logins in 30 s) |
| Peak CPU | 1.05 of 2 vCPUs (about 53%) |
| Peak memory | 0.38 GB |
| Network time, runner to perf | about 80 ms |

Normal load = 50 students: one course of about 300 students the night before an exam, with 1 in 6 active at once (300 ÷ 6 = 50). This is an estimate, not measured usage.

## 3. Smoke test

| Students | Requests | Req/s | p50 | p95 | p99 | Errors |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 24 | 0.9 | 117 ms | 138 ms | 150 ms | 0 |
| 5 | 125 | 4.3 | 114 ms | 138 ms | 159 ms | 0 |

149 requests; every request type worked (login, catalog search, course, previous exams, question bank, ordered exam, advice, My Courses, mock exam, Save progress form, autosave). First request 237 ms; not a true cold start.

## 4. Soak test

| Measure | Result |
| --- | --- |
| Load | 275 students for 30 minutes (half of N) |
| Requests | 158,330 |
| Errors | 0 |
| Throughput | 87–88.5 req/s |
| p95 in each 5-minute window | 179, 167, 171, 170, 167, 166 ms: nothing climbed |
| Server memory | 0.33–0.39 GB, flat (no leak) |
| Server CPU | average 0.45 vCPUs, peak 1.2 of 2 |

## 5. Test coverage (224 files)

| Suite | Lines | Branches | Functions | Statements |
| --- | --- | --- | --- | --- |
| Unit | 85.4% | 77.7% | 87.5% | 84.1% |
| Integration | 52.8% | 38.5% | 47.7% | 50.9% |
| **Combined** | **92.6%** | **85.0%** | **93.2%** | **91.5%** |
| Minimum allowed: unit | 84 | 76 | 86 | 83 |
| Minimum allowed: integration | 51 | 37 | 46 | 49 |
| Minimum allowed: combined | 91 | 84 | 92 | 90 |

- Weakest areas: `components/` 50.7% (browser code runs only in end-to-end tests, which aren't instrumented) and mock exams 83.6%.
- A Vitest 3.2 bug left 41 files in bracketed folders (such as `[courseId]`) out of coverage. Fixed; they're now counted.
- The two suites disagree on 1 of 14,076 code locations, so "combined" is published.
- The 10 riskiest untested pieces of code are listed in `docs/measurements.md`; 3 are in Member 1's marking and results code.

## 6. Tests in CI

| Suite | Result |
| --- | --- |
| Unit | 1,947 passed, 3 skipped |
| Integration | 299 passed |
| End-to-end | 196 passed, 1 skipped |
| Shared AI end-to-end | 1 passed |
| Lint, type-check, build | Pass |

Job times: checks 2 min 9 s to 2 min 41 s; e2e 4 min 22 s to 6 min 32 s. About 7 job-minutes per run. Flaky: `tests/integration/exam-pipeline.test.ts` expects each upload under 1 s and once took 2.86 s.

## 7. Cost of collecting the metrics

Target < 5 ms per request. 3 rounds of 20 s at 40 req/s, metrics off and on in turns.

| Page | Mean, off | Mean, on | Added | p50, off | p50, on | Added |
| --- | --- | --- | --- | --- | --- | --- |
| `/login` (no database) | 22.50 ms | 22.44 ms | −0.06 ms | 21.96 ms | 21.60 ms | −0.36 ms |
| Course page (database) | 25.84 ms | 26.47 ms | +0.62 ms | 24.97 ms | 25.42 ms | +0.45 ms |

Under 1 ms; rounds of the same setting vary by about 1 ms, which is the test's resolution.

## 8. Security and deployment

| Item | Result |
| --- | --- |
| `npm audit` at the start | 20 vulnerabilities, 4 critical |
| Next.js | 15.5.27 → 15.5.29 (PR #52, merged and live): 1 critical (remote code execution through image optimization), 1 high (Server Actions denial of service), 3 moderate |
| Live site before the fix | 3 PRs behind (`5b5d702`); now auto-deploys from `main` |
| Live home page, one sample before the fix | 1.65 s |

## 9. Targets

| Target | Result |
| --- | --- |
| Page p95 < 1 s at normal load (50) | Met: 163 ms |
| Errors < 1% at normal load | Met: 0% |
| Server-side page p95 < 500 ms | Met: worst minute 267 ms up to 200 students |
| Cost of metrics < 5 ms per request | Met: under 1 ms |
| Soak: nothing climbs over 30 min | Met: flat |
| Coverage thresholds | Met: set 1–2 points below the current baseline |
| Availability ≥ 99% | Pending: measurable once `feat/measurements` is live |

## 10. Pending

- Reliability: time to detect and recover for an app restart, a database stop (~60 s) and a redeploy; data safety; availability during each.
- `getCurrentUser` cache fix: before vs after at 50 students.
- Live-traffic numbers (availability, active users, Web Vitals) after merge.

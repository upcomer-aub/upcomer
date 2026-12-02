# Measurements: definitions

Every number on one page: [measurements-summary.md](measurements-summary.md).

Owner: Mohammed Al-Haiqi (Task 4). What each number means, how it is computed, where it comes from, and its target. Targets were confirmed on 2026-12-01.

**Status:** collection, the Performance page and coverage are built; the load, concurrency, soak and reliability results below were measured on the `perf` environment on 2026-12-02.

## Targets

| Metric | Plain meaning | How it is computed | Source | Target |
| --- | --- | --- | --- | --- |
| Availability | How often Upcomer was working | Minutes with a passing health check ÷ minutes that should have had one, over 24 h and 7 d | Health-check records; uptime monitor (Task 3) | ≥ 99% |
| Server-side response time p50 / p95 / p99 | How long the server takes to answer: typical, slow, slowest | Nearest-rank percentile of request duration, per route template | In-app timing | Page p95 < 500 ms |
| End-to-end response time p50 / p95 / p99 | How long a visitor waits for the HTML, network included | Nearest-rank percentile of JMeter elapsed time, per step and page | JMeter on a GitHub Actions runner | Page p95 < 1 s at normal load |
| Cold first request | The wait when the server has been idle or has just started | The first request of a run, reported alone and left out of steady-state percentiles | JMeter / probe | Report only |
| Throughput | Requests handled per second | Requests ÷ seconds | In-app counts; JMeter | Report only |
| Error rate | Share of requests that failed | In-app: 5xx and thrown errors ÷ requests. JMeter: any failed assertion (wrong status or wrong page) or timeout ÷ samples | In-app; JMeter | < 1% at normal load |
| Active users now | Signed-in students using Upcomer right now | Distinct users with a request in the last 5 minutes | Session activity | Report only |
| Max concurrent users | How many students can use it at once before it gets too slow | The largest step where end-to-end p95 and error rate still meet their targets, and the first step where one does not | JMeter step test | Report the breaking point |
| Slowest DB queries | Where the database is slow | Queries over 200 ms, grouped by SQL operation and table | Prisma query events | Top 5, each with a fix idea |
| Page experience | How the page feels in a real browser | 75th percentile of LCP, INP and CLS per page | Web Vitals | "Good": LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 |

**Normal load is 50 virtual users with think time** (confirmed). Assumption: one large course of about 300 students the night before an exam, with about 1 in 6 active at once (300 ÷ 6 = 50). It is an estimate, not a measurement of real usage. Higher numbers are stress levels; how far above normal load the targets still hold is the concurrency result below (550 students).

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
| Region | `iad` (US East) | `iad` | Not published by GitHub |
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

## Cost of collecting the measurements

Target: under 5 ms per request, and nothing on a request waits for the database. Measured on a GitHub runner with its own Postgres ([run 46826731196](https://github.com/upcomer-aub/upcomer/actions/runs/46826731196), `perf/results/overhead.json`): the same production build with `METRICS=off` and on, in turns, 3 rounds of 20 s at 40 requests per second per page; medians of the rounds.

| Page | Mean, off | Mean, on | Added | p50, off | p50, on | Added |
| --- | --- | --- | --- | --- | --- | --- |
| `/login` (no database) | 22.50 ms | 22.44 ms | -0.06 ms | 21.96 ms | 21.60 ms | -0.36 ms |
| `/courses/[courseId]` (database) | 25.84 ms | 26.47 ms | +0.62 ms | 24.97 ms | 25.42 ms | +0.45 ms |

The added time is under 1 ms. Rounds of the same setting differ by up to about 1 ms, so this is the limit of what the test can resolve, not an exact cost.

## Load and concurrency (perf)

All on the `perf` environment (Railway, `iad`: app 2 vCPU, its own Postgres 18), app commit `6dcc6af` (the same app code as `3d18b03`, which only changed the seed). The load comes from JMeter on GitHub-hosted runners (4 CPUs, 16 GB). One virtual student logs in once with its own account (`perf-NNN`), then loops: catalog search, course, previous exams, question bank, ordered exam, advice, My Courses, their mock exam, a "Save progress" form and the countdown's autosave, pausing 3 s ± 1 s before every request. Every page checks its status and content. End-to-end times include the network; the network from a runner to perf was about 80 ms on the runner of the full test and about 20 ms on the step-up runners, which is why the full test's p50 is higher at fewer students.

### Headline

**Upcomer serves 550 concurrent students with an end-to-end page p95 of 566 ms and 0% errors** (173 requests per second). At 600 students page p95 was 1381 ms, over the 1 s target; errors stayed at 0%. N is pinned to within 50 students (9% of N).

**What ran out: the app's CPU.** Railway shows perf's CPU peaking at 2.20 of its 2 vCPUs (maxed) while its memory peaked at 0.43 GB. The runners stayed at or under 24% CPU and 15% memory, so the load generator did not limit any step. Other signs that the app's CPU was the limit: no errors, no timeouts and no slow database queries at 600; the requests per second stopped growing in step with the students (1.5× the students from 400 to 600 gave 1.35× the requests); and every page slowed by the same amount, which is what a queue for one shared CPU looks like, not one slow query.

**One fix idea for raising N:** cache the pages every student sees the same (catalog, course, previous exams, question bank are the same for every student of a course) with `unstable_cache` and tag invalidation on admin edits, so most requests skip rendering and the database. Running two app replicas behind Railway's load balancer would roughly double the CPU as well, but costs money; the cache costs nothing.

### Every step

| Students | Requests/s | p50 | p95 | p99 | Errors | Runner CPU avg / max | Target met | Run |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | 3.2 | 111 ms | 136 ms | 193 ms | 0.00% | not recorded* | yes | full |
| 25 | 7.7 | 113 ms | 154 ms | 207 ms | 0.00% | not recorded* | yes | full |
| 50 | 14.9 | 109 ms | 163 ms | 207 ms | 0.00% | not recorded* | yes | full |
| 100 | 29.8 | 110 ms | 168 ms | 216 ms | 0.00% | not recorded* | yes | full |
| 200 | 58.4 | 113 ms | 227 ms | 692 ms | 0.00% | not recorded* | yes | full |
| 300 | 99.2 | 27 ms | 57 ms | 146 ms | 0.00% | 6% / 23% | yes | step-up |
| 400 | 131.4 | 32 ms | 119 ms | 233 ms | 0.00% | 6% / 24% | yes | step-up |
| 500 | 158.0 | 125 ms | 310 ms | 501 ms | 0.00% | 7% / 18% | yes | search |
| **550 = N** | **173.0** | 57 ms | **566 ms** | 2342 ms | **0.00%** | 8% / 19% | **yes** | search |
| 600 | 178.0 | 165 ms | 1381 ms | 2039 ms | 0.00% | 9% / 20% | **no: p95** | step-up |

\* The full test ran before the runner's CPU was recorded. Its heaviest step (200 students, 58 requests/s) asked the runner for a third of the 300-student step's work, which used at most 23%, so it cannot have been limited by the runner.

Perf's own CPU and memory were not read per step; Railway's peak over the whole climb is given above. The full test's numbers are from 3 minutes including the 30 s ramp; the step-up and search steps measure only the 3 minutes after the ramp and a 10 s grace (students arrive at most 10 a second, as each login costs a bcrypt hash).

**How N was found:** the full test ([run 46895813718](https://github.com/upcomer-aub/upcomer/actions/runs/46895813718)) at 10 to 200 students; the step-up test ([run 46919882156](https://github.com/upcomer-aub/upcomer/actions/runs/46919882156)) at 300, 400, 600, stopping at the first miss; then a binary search at 500 ([run 46922597656](https://github.com/upcomer-aub/upcomer/actions/runs/46922597656)) and 550 ([run 46923526686](https://github.com/upcomer-aub/upcomer/actions/runs/46923526686)), 3 minutes each, until the gap was within 10% of N. Results: `perf/results/load-full.json`, `load-stepup.json`, `load-search-500.json`, `load-search-550.json`. Tools: `perf/load.ts` (smoke, full), `perf/stepup.ts` (step-up, search, soak; 1 to 4 runners, merged per step).

**Against Railway's own numbers (full test):** Railway counted 23,831 requests and 0 errors; the test's 23,048 page and save requests, plus 2 login requests for each of the 385 students and the dozen start-up checks, give the same total. Railway's p95 (at most 267 ms) is above the test's 227 ms at 200 students although the test includes the network, because Railway's covers every request, logins included (opening the login page had p95 745 ms at 200 students), and is the worst of its short windows, while the test's is pages only over the whole step.

## Test coverage

Coverage is the share of code that the automated tests run. It shows code no test reaches; it does not show that a test checks the right thing.

- **Collected by** the unit tests (`npm run test:coverage`) and the integration tests on CI's Postgres (`npm run test:integration:coverage`), with `@vitest/coverage-v8`. `npm run coverage:summary` reports lines, branches, functions and statements per suite, per layer and per feature (`tests/coverage-report/areas.ts`). CI writes the table to the job summary and keeps the HTML reports as artifacts.
- **Combined** means run by either suite. The suites compile a file slightly differently, so hits are added place by place; a place only one suite mapped keeps that suite's hits. Combined is published only when every file is in both suites and they disagree on at most 0.1% of the places; the report says how many.
- **Included:** `lib/`, `app/`, `components/`, `middleware.ts`, `instrumentation.ts` (`.ts` and `.tsx`). A file no test loads counts as 0%.
- **Excluded:** type declarations (`*.d.ts`), the generated Prisma client, configuration files, tests, `prisma/` (schema, seeds), `scripts/`, `eval/`, `perf/`, CSS and fonts.
- **E2E tests** are not instrumented. They are reported as a table of features and the Playwright specs that exercise them.

### Coverage baseline (unchanged main)

Measured on commit `12781a3`, whose `lib/`, `app/` and `components/` are identical to `main` at `8ed2b31`. 224 files. CI run [46739982780](https://github.com/upcomer-aub/upcomer/actions/runs/46739982780). Vitest 3.2 had left 41 files with bracketed folder names (such as `[courseId]`) out of one or both suites instead of counting them as 0%; they are added back here at 0%, and later runs count them (`tests/coverage-report/bracket-paths.ts`).

| Suite | Lines | Branches | Functions | Statements |
| --- | --- | --- | --- | --- |
| Unit | 85.4% | 77.7% | 87.5% | 84.1% |
| Integration (CI Postgres) | 52.8% | 38.5% | 47.7% | 50.9% |
| Combined | 92.6% | 85.0% | 93.2% | 91.5% |

The two suites map 1 of 14,076 places differently (in `lib/files.ts`), so the combined numbers are exact to 0.01%.

| Layer (combined) | Lines | Branches | Functions | Statements |
| --- | --- | --- | --- | --- |
| `app/` | 90.5% | 79.7% | 90.9% | 89.6% |
| `components/` | 52.4% | 67.1% | 66.6% | 50.7% |
| `lib/` | 96.5% | 89.1% | 96.9% | 95.2% |
| `middleware.ts` | 100% | 100% | 100% | 100% |

| Feature (combined) | Lines | Branches | Functions | Statements |
| --- | --- | --- | --- | --- |
| Auth and profile | 99.3% | 93.0% | 100% | 99.4% |
| Courses | 95.2% | 87.5% | 98.0% | 93.8% |
| Question bank | 97.4% | 93.8% | 98.7% | 96.8% |
| Practice and progress | 96.4% | 84.9% | 97.5% | 95.5% |
| Ingestion and pipeline | 95.8% | 88.4% | 96.1% | 94.2% |
| Admin | 91.4% | 80.5% | 91.6% | 89.9% |
| Advice | 90.4% | 81.5% | 83.3% | 89.7% |
| Mock exams | 84.8% | 81.9% | 89.7% | 83.6% |
| Shared (logger, rate limit, theme, text helpers) | 77.4% | 74.3% | 70.0% | 74.7% |

`components/` is low because most client components are tested through their pages, which the unit tests render on the server; their browser-only code (event handlers, the countdown) runs only in the E2E tests, which are not instrumented.

**Proposed thresholds** (a ratchet, about one point below the baseline; not enforced until confirmed):

| Suite | Lines | Branches | Functions | Statements |
| --- | --- | --- | --- | --- |
| Unit | 84% | 76% | 86% | 83% |
| Integration | 51% | 37% | 46% | 49% |
| Combined | 91% | 84% | 92% | 90% |

### E2E tests by feature

| Feature | Playwright specs |
| --- | --- |
| Sign up, log in, My Courses | `auth-my-courses`, `critical-journey` |
| Password reset | `password-reset` |
| Profile | `profile` |
| Catalog and search | `course-discovery`, `critical-journey` |
| Course workspace, exams, materials, opening files | `course-workspace`, `critical-journey`, `exam-card-feedback` |
| Question bank and ordered exam | `question-bank`, `consolidated-exam`, `consolidated-exam-edge-cases`, `question-screenshots` |
| Question reports (student and admin) | `question-reports` |
| Question corrections (admin) | `admin-question-corrections` |
| Study progress, personal order | `study-progress`, `personal-order` |
| Topic confidence, strengths, covered topics, study next | `topic-confidence`, `topic-strengths`, `topic-covered`, `study-next`, `untagged-topics` |
| Practice sets (weak topics) | `practice-set` |
| Generated practice questions (AI) | `shared-ai` (fake AI provider), `ali-slim-sprint4` |
| Mock exams: create, sit, timed, autosave | `mock-exams` |
| Mock exam versions | `mock-exam-versions` |
| Marking and answer keys | `mock-marking` |
| Results and AI feedback | `mock-results`, `shared-ai` |
| Walkthroughs | `walkthroughs` |
| Advice: publish, feed, edit, votes, replies, reports, separation | `advice-feed`, `advice-changes`, `advice-votes`, `advice-comments`, `advice-reports`, `advice-separation` |
| Advice moderation (admin) | `advice-moderation` |
| Student submissions and review | `student-submissions`, `admin-submission-review` |
| Uploads and exam processing (admin) | `admin-uploads`, `admin-exam-processing`, `exam-processing-reliability` |
| File metadata, replace and remove (admin) | `admin-file-metadata`, `ali-slim-sprint4` |
| Catalog management (admin) | `admin-catalog` |
| Monitoring | `admin-monitoring` |
| Performance page and public endpoints | `admin-performance` |
| **No E2E test** | Rebuilding a question bank with the AI pipeline (admin); review of AI-generated rubrics (admin), except where `shared-ai` opens the page; the real DeepSeek provider (every AI test uses a fake one by design) |

### Riskiest untested code

From the combined baseline: code that no unit or integration test runs, ordered by risk (permissions and data first). The E2E tests may reach some of it in a browser; that is not measured. For the owners of each area; this task writes no tests in other members' areas.

| # | Where | Untested | A test should check |
| --- | --- | --- | --- |
| 1 | `lib/answer-key-actions.ts` | All of `saveAnswerKeyAction` and `reviewGeneratedRubricAction` | A student or visitor is refused before anything is saved; the key text never appears in the redirect URL |
| 2 | `lib/files.ts:18`, `:52-59` | Refusing a storage key that leaves the storage folder; the missing-file and unsafe-key branches | `../` and absolute keys are refused and logged as `invalid_storage_key`; a missing file gives `missing_file` with its course |
| 3 | `lib/file-management.ts:38`, `:60-66`, `:139` | Refusing a destination outside the storage folder; cleanup when the file is already gone; rollback after a failed replace | A symlinked or escaping destination is refused with nothing changed; a failed replace leaves no staged file behind |
| 4 | `app/question-previews/[questionId]/[region]/route.ts:29`, `:45`, `:48`, `:55` | A bad region number; a stored file that no longer matches the question's file; a page or crop outside the PDF | Each answers "unavailable" and never renders another file |
| 5 | `app/courses/[courseId]/advice/actions.ts` | All of `publishAdviceAction` | The author is the session user even when the form names another; a refusal keeps the typed values out of the URL |
| 6 | `app/courses/[courseId]/mock-exams/[mockExamId]/results/feedback-action.ts` | All of it | A visitor is sent to log in; nothing goes to DeepSeek unless consent is exactly "deepseek"; only IDs reach the URL |
| 7 | `lib/mock-marking.ts:60-64`, `:74-77`, `:201-218` | Recording outcomes one by one after a batch fails; two markings of one exam at once; the answer-key list and one group | A failed event batch still records the rest; concurrent marking marks once; a group of another course is not returned |
| 8 | `components/mock-exam-timer.tsx` (112 of 124 statements) | The countdown's autosave and the final save at zero | A save during a lost session says so and keeps the typed answers; the final save submits once; a failed save is retried |
| 9 | `lib/mock-results.ts:20-24`, `:39-41` | The results rate limit; marking a submitted exam before showing results | The 61st read in a minute is refused and logged; an exam that cannot be marked shows `not_marked`, never unmarked results |
| 10 | `lib/question-bank-actions.ts:10-21` | All of `rebuildWithAi` | An unknown course gives `not_found`; an AI or extraction failure changes nothing and returns its reason; a stale snapshot is refused |

Items 1, 7 and 9 are in Task 4's owner's own earlier work (marking and results, US-49 and US-50).

## Reliability and recovery (perf only)

Every experiment runs on the `perf` environment. The failure is caused by hand in Railway's dashboard, and the reliability probe (`.github/workflows/reliability-probe.yml`, `perf/probe.ts`) watches from a GitHub runner.

| Number | Plain meaning | How it is computed |
| --- | --- | --- |
| Time to detect | How long until the health check noticed | From the last good probe before the failure to the first failed `/api/health`. The failure began at most one probe interval earlier, so this is the longest it can have taken |
| Time to recover | How long until visitors were served again | From the same start to the first of 3 good probes in a row (health and a real course page) with no failure after them |
| Availability during the experiment | Share of probes that worked | Probes where both the health check and the page passed ÷ all probes |
| Errors users saw | What a visitor got instead of the page | The page probe's failures by kind: no connection, timeout, 5xx, wrong content |
| Data safety | Whether a confirmed save was ever lost | Every second probe saves a new answer to a mock exam ("Save progress"). Afterwards the stored answer must be the last one the app confirmed, or a later one it never confirmed. Saves during the outage are counted as confirmed, refused clearly, sent to log in, or failed with an error page |

The probe checks every 5 s, so every time is exact to about 5 s. The health endpoint is public and says only ok or fail; which dependency failed is in the `HealthCheck` table and on the Performance page.

### Soak test

275 students (half of N) for 30 minutes after a 30 s ramp, the same loop and pauses as the concurrency test ([run 46926083551](https://github.com/upcomer-aub/upcomer/actions/runs/46926083551), `perf/results/soak.json`, app `6dcc6af` code). 158,330 requests, **0 errors**.

| Window | Requests/s | p50 | p95 | p99 | Errors |
| --- | --- | --- | --- | --- | --- |
| Start (minutes 0–5) | 87.4 | 114 ms | 179 ms | 266 ms | 0% |
| Middle (minutes 12.5–17.5) | 88.3 | 112 ms | 170 ms | 214 ms | 0% |
| End (minutes 25–30) | 87.9 | 112 ms | 166 ms | 209 ms | 0% |
| Whole 30 minutes | 88.0 | 113 ms | 170 ms | 214 ms | 0% |

**Nothing climbed:** per 5 minutes, p95 was 179, 167, 171, 170, 167 and 166 ms; the first window is the only higher one, the warm-up after the ramp. Requests per second held at 87–88.5. **Perf itself (Railway):** memory 0.33–0.39 GB and flat through the 30 minutes, so no leak; CPU averaged 0.45 of its 2 vCPUs, peak 1.2. Not measured: the runner's CPU (the summary step crashed on the 160,000 samples after the run, a bug in the summary since fixed; the requests were all recorded).

**AI unavailable:** with the AI features switched off, each AI page should say the feature is unavailable and every other page should work.

Results are added here and on the Performance page once the experiments have run.

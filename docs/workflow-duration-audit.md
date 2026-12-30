# Workflow duration audit

Inventory of every Forgejo workflow job in this repository, its declared caps, and its
**observed** duration read out of real CI logs. Required by the duration and runner-image
policy in `AGENTS.md` ("Continuous integration").

Audit window: runs **5261–5374** (`index_in_repo` 556–582), 2026-09-04 14:29:59Z –
2026-09-05 02:46:49Z, `develop` at `a5e5a7a`. 85 jobs, every log reachable.

Supersedes the 5155–5260 / 2026-09-04 02:43–14:22 window. Every number below was re-read from
the job logs on 2026-09-05 09:49–10:02Z; none was carried over. Where a figure moved, the old one
is named so the change is checkable rather than silent. **Two conclusions of the previous window
do not survive this one** — see "Concurrency explains the body, not the tail" and finding 2.

## Method, and why the obvious source is wrong

Durations here are the span between the **first and last timestamped line of each job's own
log** (`/api/v1/repos/kognabo/font/actions/jobs/{job_id}/logs`), which is the runner's own
clock from "received task" to the last post step.

Two sources that look like they answer this and do not:

- **`/actions/tasks` `updated_at`.** It is bulk-rewritten. Over the tasks retained for this repo
  it gives a median `build` duration of **118 776 s** — 33 hours. Do not compute a duration
  from it.
- **`⭐`-to-`⭐` spans in the log.** This runner emits `⭐` only for Main and Post steps — in a
  `mechanical` log the only three are `Run Main Checkout`, `Run Post Setup Node.js` and
  `Run Post Checkout` — so that span is the whole job body, not a step. A "95 s checkout" is
  this mistake.

Job ids come from `/actions/runs/{run_id}/jobs`, which takes the run **id** — not
`index_in_repo`, which silently returns another repository's jobs with HTTP 200. The jobs
endpoint carries no timestamps at all (`id`, `run_id`, `name`, `runs_on`, `task_id`, `status`);
the log is the only clock.

### Timing a step, when the runner marks no step boundaries

Because `⭐` does not mark intermediate steps, a step is timed from **npm's own banner** — the
`> @kognabo/font@0.0.0 <script>` line the step's `run:` prints — to the next output. That line
is unambiguously inside the step, so the span is a lower bound on the step and never includes
the step before it. Every per-step figure below is measured that way.

### Concurrency, fleet-wide

Job ids are allocated across the whole Forgejo instance, so "what else was on the runner" is
answerable: enumerate `/actions/runs/{id}/jobs` for all sixteen kognabo repositories, keep the
ids in the window's range, and read each log's first and last line. Ids 16150–16360 map to 211
jobs, 198 of them with readable timestamps. A log is only reachable through **its own**
repository's path — `font/actions/jobs/16496/logs` is a 404 for a `lab-controls` job — so the
repo→id map has to be built before any log is fetched.

### One run is excluded, and why

Run **562** (`5312`, `pull_request`, 20:06Z) is not in any table. Its `ocr` job log contains
`Mechanical Direction Validation Report`, and no other `ocr` job in the window does; the run has
no `mechanical` job at all. It is a stale branch still running the **pre-split** `build.yml`,
where `validate:mechanical` lived inside `ocr` — the split is `710d99a` (#268), 2026-09-01
15:02Z, three days before this run. Its 169.0 s is the old combined job, not this repository's
`ocr`, and averaging it in overstates `ocr`'s worst case by 39.2 s.

## Inventory

All six jobs declare `runs-on: ubuntu-latest` and `timeout-minutes: 3`. The runner kills at
**180 s**. `npm run check:workflow-timeouts` reports 47 steps across 3 workflows, matching the
step column below.

| workflow | job | triggers | `needs:` | steps | step caps | job cap |
|---|---|---|---|---:|---|---|
| `build.yml` | `build` | push, pull_request, dispatch | — | 7 | 7 × 2m | 3m |
| `build.yml` | `ocr` | push, pull_request, dispatch | — | 6 | 6 × 2m | 3m |
| `build.yml` | `ocr-json` | push, pull_request, dispatch | `ocr`, `if: always()` | 6 | 6 × 2m | 3m |
| `build.yml` | `mechanical` | push, pull_request, dispatch | `ocr-json`, `if: always()` | 6 | 6 × 2m | 3m |
| `deploy.yml` | `push_showcase` | push (`develop`), dispatch | — | 13 | 2,2,1,2,2,2,2,1,1,1,2,1,2 | 3m |
| `publish.yml` | `publish_release` | push (`main`), dispatch | — | 9 | 2,1,1,2,2,2,1,1,2 | 3m |

## Observed durations

Successful jobs only, log-derived, seconds. Run 562 excluded (see above).

| job | n | min | median | max | worst margin under 180 s | previous max |
|---|---:|---:|---:|---:|---|---:|
| `build` | 18 | 86.6 | 97.2 | **120.6** | 59.4 s (33%) | 131.2 |
| `ocr` | 19 | 86.6 | 98.8 | **129.8** | 50.2 s (28%) | 149.9 |
| `ocr-json` | 19 | 64.6 | 67.7 | **77.5** | 102.5 s (57%) | 70.6 |
| `mechanical` | 19 | 114.0 | 116.8 | **159.4** | **20.6 s (11%)** | 167.9 |
| `push_showcase` | 5 | 80.1 | 103.1 | **109.3** | 70.7 s (39%) | 129.4 |
| `publish_release` | **0** | — | — | — | **never observed** | — |

Split by trigger. A push to `develop` starts `build.yml` **and** `deploy.yml`, so three jobs
begin at t=0; a `pull_request` starts two.

| job | `push` to `develop` | `pull_request` |
|---|---|---|
| `build` | 97.3–120.6, median 107.2 (n=6) | 86.6–104.1, median 89.5 (n=12) |
| `ocr` | 110.3–129.8, median 118.2 (n=6) | 86.6–102.8, median 94.5 (n=13) |
| `ocr-json` | 65.0–69.8, median 67.2 (n=6) | 64.6–77.5, median 67.7 (n=13) |
| `mechanical` | 114.5–131.2, median 118.8 (n=6) | 114.0–**159.4**, median 116.8 (n=13) |

## Concurrency explains the body, not the tail

The previous window concluded that "the trigger, not the run, sets the load", and read
`mechanical`'s margin "as a function of the trigger". The medians above still support the first
half — every `build.yml` job has a higher median on a push than on a `pull_request`. **The tail
does not.** Both worst observations in this window occurred with the *least* company on the
runner, measured fleet-wide rather than in-repo:

| observation | overlapping jobs anywhere in the fleet | peak simultaneous |
|---|---:|---:|
| `mechanical` **159.4 s** (run 568, worst) | **0** | 0 |
| `mechanical` 114.0 s (run 572, best) | 0 | 0 |
| `mechanical` 131.2 s (run 564) | 3 | 1 |
| `ocr` 129.8 s (run 564, worst) | 3 | 3 |
| `ocr` 102.0 s (run 567, most loaded) | 6 | 4 |
| `ocr` 86.6 s (run 572, best) | 1 | 1 |

`mechanical`'s slowest and its four fastest ran under **identical** conditions: nothing else in
any kognabo repository was on the runner. A 45.4 s spread with the concurrency held at zero is
not a concurrency effect, and no cap change follows from it.

The one comparison that does isolate concurrency cleanly is the deploy job on its own: run 559
was a `workflow_dispatch` of `push_showcase` with nothing beside it — **80.1 s**, against
93.6–109.3 s for the four that ran beside `build.yml`. That is 1.2–1.4x, narrower than the
1.4–1.6x the previous window measured the same way.

## `mechanical`'s variance is one step, and that step is near its own cap

`mechanical` is the thinnest-margin job, so it is worth splitting. Timing
`validate:mechanical` from its npm banner to the first line of its report, across all 19
successful `mechanical` jobs:

| | min | max | spread |
|---|---:|---:|---:|
| `validate:mechanical` step | 68.4 s | **110.6 s** | **42.2 s** |
| everything else in the job | 45.4 s | 54.0 s | 8.5 s |

The job's whole 45.4 s spread is this one step; the other five steps together move by 8.5 s. The
step is also not flat over time — runs 556–567 sit at 75.1–80.6 s and runs 569–581 at
68.4–70.9 s, with no workflow edit between them.

The worst observation, run 568, is **110.62 s** against that step's `timeout-minutes: 2`. That
is **9.4 s of step headroom**, tighter than the 20.6 s of job headroom the table above reports,
and it is the number to watch rather than the job cap. The step is `continue-on-error: true` and
is the last in the job, so a cap firing there cannot redden anything — what it removes is the
report. An advisory check that prints nothing and an advisory check that passed look identical
in this log.

No cap change is proposed here. `AGENTS.md` forecloses raising it ("Lower the step cap rather
than raise the job cap"), and the advisory step is already in its own job, which is what #293
was for.

## The three jobs the window did not complete

None of them is a cap that was sized wrong.

| run | job | elapsed | why |
|---|---|---:|---|
| 558 (`5263`) | `push_showcase` | 165.7 s | deploy smoke probe stalled — 61.59 s of silence after `showcase routing assets generated`, then `act`'s `SUMMARY.md` copy deadline |
| 577 (`5366`) | `push_showcase` | 103.1 s | deploy smoke probe again — `✅ Root page: 200`, then `⚙️ [runner]: exitcode '28': failure` 10.05 s later. curl 28 is an operation timeout, and `set -e` ended the accumulator at the first one |
| 573 (`5362`) | `build` | 75.1 s | a real assertion, on a PR head: `l and \| share 94.4% of their ink, past 94%`. `ℹ fail 1`. The gate from #311 doing its job |

Both `push_showcase` failures are #314, and **#315 fixed it inside this window** — merged
02:41:49Z, and the very next deploy, run 582 at 02:41:52Z, is green at 93.6 s. No
`push_showcase` failure appears after the fix. The `build` failure is not an infrastructure
event at all and is not retryable.

`act`'s `unable to copy "/var/run/act/workflow/SUMMARY.md"` line appears on run 558 and names
nothing: it is printed on the way out of a step that ended for its own reason. Do not read it as
a cause (`runner-image#27`, `lab-controls#389`).

## Findings

1. **Every job's worst case improved, and no workflow changed to make it happen.** `build`
   131.2 → 120.6 s, `ocr` 149.9 → 129.8 s, `mechanical` 167.9 → 159.4 s, `push_showcase`
   129.4 → 109.3 s. `ocr-json` is the exception, 70.6 → 77.5 s, and it remains the flattest job
   in the repository (64.6–77.5 s over 19 runs).
2. **"Read the margin as a function of the trigger" is withdrawn.** It holds for the median and
   fails at the tail: this window's two worst observations ran with zero and one concurrent job
   fleet-wide. Concurrency is real — 1.2–1.4x on the isolated deploy comparison — but it does
   not explain the worst case, and sizing a cap against the trigger would have missed run 568
   entirely.
3. **`mechanical` remains the job to watch, but for its step, not its job cap.** 20.6 s under
   the job cap; 9.4 s under `validate:mechanical`'s own 2-minute step cap. Splitting the job
   further would not help — one step is 68% of it.
4. **`publish_release` has still never run** in the retained window, so its 9 steps and
   3-minute cap remain a prediction rather than a measurement. This is the single reason #268
   stays open.
5. **`apt`+`pip` is still the repeated cost, and it is in all five observed jobs.** From
   `setup-node` finishing to the end of `pip3 install`: `build` 33.8–51.7 s, `ocr` 34.1–49.2 s,
   `ocr-json` 30.9–34.6 s, `mechanical` 31.2–36.6 s, `push_showcase` 31.4–44.7 s. No workflow
   edit reaches it; `AGENTS.md` routes preinstall requests to Lewis and `runner-image`, and this
   audit does not file one.
6. **A stale branch can put a superseded topology in the sample.** Run 562's `ocr` ran
   `validate:mechanical` inside it three days after `710d99a` (#268) split that step out of
   `ocr` on 2026-09-01, and reads as a 169.0 s `ocr` — 39.2 s worse than the real worst. My 2026-09-05 01:45Z comment on #268
   published that 169.0 s and an 11.0 s headroom for `ocr`; both are wrong, and the corrected
   figures are 129.8 s and 50.2 s. Check what a job actually ran before counting it.

## Policy compliance

- Every ordinary job that completed is under three minutes: worst observed 159.4 s
  (`mechanical`, run 568). ⚠️ **Three jobs in the window did not complete** — two deploy smoke
  probes (#314, fixed by #315 inside the window) and one real assertion failure. Recorded above
  rather than counted as durations.
- Every job declares `runs-on: ubuntu-latest`; no 10-minute runner is used or requested. ✅
- Every job and step carries `timeout-minutes`; `npm run check:workflow-timeouts` enforces that,
  the runner label, and that every step's cap is strictly below its job's. Runs inside
  `npm run verify`. ✅
- No cap was raised in this window. ✅
- No timeout was probed deliberately. Every number above comes from a run that was going to
  happen anyway. ✅

Known gap, tracked separately in **#287**: carrying a step cap is not the same as having one
that *can fire*. With a 3-minute job cap and integer-only step caps, any job with four or more
steps has step caps summing past the job cap, so most of them can never be reached.
`validate:mechanical` at 110.6 s of a 120 s cap is the closest this window came to a reachable
step cap firing, and it is reachable only because it is last.

## Exceptions

None. No timeout exception and no runner exception exists in this repository; `AGENTS.md`
records the same under "Timeout exceptions" and "Runner exceptions".

## Refreshing this

Re-read the numbers from logs before reusing them, and check three things the tables above got
wrong at least once between windows:

- **What the job actually ran.** Grep each log for a step that should not be in it before
  counting the job. Run 562 is the worked example.
- **What else was on the runner.** In-repo concurrency is not the fleet's; build the repo→id map
  first. Two of this window's extremes are invisible without it.
- **Which cap is binding.** A job's margin under 180 s can be three times its worst step's
  margin under its own cap. Time the steps of the tightest job, not just the job.

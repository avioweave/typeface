#!/usr/bin/env node
/**
 * Every job and every step in this repo's Forgejo workflows carries a cap.
 *
 * The runner kills a job at about three minutes, and that ceiling is the
 * instance's rather than this repository's own `timeout-minutes: 3`. This file
 * used to say the measurement had to come from a repo that declares more,
 * because every job here declares 3 and a kill at 180 s is then unattributable
 * by construction. That was true of the workflows, not of the repository: a
 * `workflow_dispatch`-only probe on a branch can declare whatever cap it likes.
 * One did. See RUNNER_CAP_MINUTES below.
 *
 * A job-level cap does not help: it ends the job at the same wall clock the
 * runner would have, and names nothing. A step-level cap does, because the
 * step that ran out of time is the step the log stops in.
 *
 * That is the whole reason this gate exists rather than a review habit. Three
 * font workflows had eleven seconds of runway between them and the cap and
 * nobody could see it, because the only steps anybody had capped were the ones
 * somebody had already watched fail.
 *
 * Carrying a cap and having a cap that can fire are different properties, and
 * for its first two versions this gate only checked the first (#287). A step
 * capped at or above its job's cap never reports: the job cap gets there
 * first, and the run ends as `cancelled` naming nothing - the exact failure
 * the paragraph above says a step cap prevents. So every step's cap must be
 * *strictly* below its job's cap.
 *
 * The stronger rule - that the prior caps plus this one fit inside the job cap,
 * so *every* step is reachable - is not enforceable here, and the reason is
 * arithmetic rather than taste. `timeout-minutes` is integer minutes, so the
 * smallest cap is 1; under a three-minute job cap that rule fails by
 * construction for any job of more than three steps, and `push_showcase` has
 * thirteen. Satisfying it would mean either splitting one job into thirteen,
 * each paying its own checkout and install, or declaring job caps above the
 * policy - which is the thing the runner rule below exists to stop. The same
 * trade was made in `lab-controls` (`check-workflow-gates.mjs`, rule 5).
 *
 * Worth being explicit about what the weaker rule gives up, because it is not
 * free: with steps of 2 under a job of 3, two of them overrunning *together*
 * still reaches the job cap first. What it keeps is that *one* hung step is
 * always named, which is the case this gate was written for.
 *
 * An uncapped step is allowed only when the workflow says why, on the line
 * above it:
 *
 *     # timeout-exception: <reason>
 *     - name: Something that genuinely cannot be bounded
 *
 * The reason has to be written down twice - here and in `AGENTS.md` - because
 * the exception is a policy decision and the workflow file is not where people
 * look for policy.
 *
 * The same gate checks `runs-on`. A cap of three minutes only means anything on
 * the runner that enforces three minutes; moving a job to the 10-minute runner
 * is the one edit that makes an overlong job pass without splitting it, and
 * `AGENTS.md` already forbids it in prose that nothing reads. The 10-minute
 * runner is reserved for Docker-image builds Lewis has approved by name, and
 * `runner-image` is the only such approval - not this repository. A job that
 * needs another label says so the same way an uncapped step does:
 *
 *     # runner-exception: <reason>
 *     job-name:
 */

import { readFileSync, readdirSync } from 'node:fs';

const WORKFLOW_DIRECTORY = '.forgejo/workflows';

/**
 * Minutes a job may claim before the runner's own cap makes the number a lie.
 *
 * Measured, not assumed (#367), and measured twice — once here and once next
 * door, because the two answer different halves of the question.
 *
 * **Directly, in this repository.** `probe/367-cap-ceiling` carries
 * `.forgejo/workflows/probe-cap.yml`, `workflow_dispatch` only: one job,
 * `timeout-minutes: 6`, one step capped at 5, burning a fixed 240 s whatever
 * the runner's speed so that it cannot finish early the way run 6089's `ocr`
 * did at 78.2 s. Run 6378, 2026-09-11: task received 07:09:24.728Z, last
 * printed `above_cap elapsed=170s` at 07:12:15.777Z, `🏁 Job failed` at
 * 07:12:24.690Z — **179.96 s**, ending in `The runner cancelled the job because
 * it exceeds the maximum run time`. Neither declared number is 180, and the
 * job never reached 240.
 *
 * **Across the forge.** `kognabo/foundation` is the only repo here whose
 * ordinary workflows declare job caps above three, so it is the only place the
 * ceiling can be watched without a probe. Every job log of its 80 most recent
 * runs — 370 jobs, 2026-09-08T08:29Z to 2026-09-09T18:22Z, all
 * `runs-on: ubuntu-latest` — read first timestamp to last:
 *
 *   | job          | declared cap | wall    | outcome                          |
 *   | ------------ | ------------ | ------- | -------------------------------- |
 *   | `build_lab`  | 12 min       | 181.8 s | cancelled, exceeds max run time  |
 *   | `test_sweeps`| 11 min       | 180.9 s | cancelled, exceeds max run time  |
 *   | `build`      | 14 min       | 180.3 s | cancelled, exceeds max run time  |
 *   | `lint`       | 12 min       | 172.1 s | succeeded — the longest that did |
 *
 * Three caps, three different declared values, all stopped within 1.8 s of
 * 180. No job in the window succeeded past 172.1 s. The ceiling is real and it
 * is not the workflow's own number.
 *
 * So `3` here is a policy choice measured against that instance ceiling, not a
 * restatement of a runner setting. It sits at the ceiling rather than under it:
 * 3 minutes is 180.0 s against a probe killed at 179.96 s and fleet kills at
 * 180.3 s and 180.9 s, so the slack is 0.0 s, and the longest job that ever
 * succeeded in the window ran 172.1 s. Raising it would not buy a job more wall
 * clock; it would only stop the declared number from being the thing that names
 * the failure.
 *
 * The kill is logged, contrary to what this file used to say: all three lines
 * above were read out of the retained job logs at
 * `/api/v1/repos/{owner}/{repo}/actions/runs/{runId}/logs`, each ending in
 * `The runner cancelled the job because it exceeds the maximum run time`. What
 * the kill does not name is the *step*, which is what the rule below is for.
 */
export const RUNNER_CAP_MINUTES = 3;

/** Labels an ordinary job in this repository may claim. */
export const APPROVED_RUNNERS = ['ubuntu-latest'];

/** Images allowed to replace the runner's default container image. */
export const APPROVED_CONTAINER_IMAGES = [
  'git.lewismoten.com/kognabo/runner-image:php-8.5-node-26',
];

const TIMEOUT = /^\s*timeout-minutes:\s*(\d+)\s*$/m;
const RUNS_ON = /^ {4}runs-on:\s*(\S+)\s*$/m;
const EXCEPTION = /^\s*#\s*timeout-exception:\s*(\S.*)$/;
const RUNNER_EXCEPTION = /^\s*#\s*runner-exception:\s*(\S.*)$/;
const CONCURRENCY_GROUP = /^concurrency:\s*\n {2}group:\s*\S.*\n {2}cancel-in-progress:\s*true\s*$/m;
const RELEASE_CONCURRENCY_EXCEPTION =
  /^#\s*concurrency-exception:\s*release publishes cannot be cancelled safely\s*\nconcurrency:\s*\n {2}group:\s*\S.*\n {2}cancel-in-progress:\s*false\s*$/m;

/**
 * The `<marker>: <reason>` written in the comment block directly above `at`,
 * or '' when there is none. Stops at the first blank or non-comment line, so a
 * marker only ever speaks for the thing it sits on.
 */
function markerAbove(lines, at, marker, floor = 0) {
  for (let above = at - 1; above > floor; above -= 1) {
    const line = lines[above];
    if (line.trim() === '') break;
    const found = marker.exec(line);
    if (found) return found[1];
    if (!/^\s*#/.test(line)) break;
  }
  return '';
}

/** The workflow files on disk, globbed so a new one cannot arrive uncovered. */
export function workflowFiles(directory = WORKFLOW_DIRECTORY, read = readdirSync) {
  return read(directory)
    .filter((entry) => /\.ya?ml$/.test(entry))
    .map((entry) => `${directory}/${entry}`)
    .sort();
}

/** Release publishes may finish after `npm publish` has begun; do not cancel them. */
function hasConcurrencyPolicy(workflow, text) {
  return CONCURRENCY_GROUP.test(text) || (workflow.split('/').at(-1) === 'publish.yml' && RELEASE_CONCURRENCY_EXCEPTION.test(text));
}

/**
 * The jobs in a workflow, each with its own lines and its steps.
 *
 * Line-based rather than parsed: the repo has no YAML dependency, and the two
 * shapes this needs to tell apart - a job key and a step item - are both
 * anchored at a known indent. A parser would also drop the comments, and the
 * exception marker is a comment.
 */
export function jobs(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /^jobs:\s*$/.test(line));
  if (start === -1) return [];

  const found = [];

  for (let index = start + 1; index < lines.length; index += 1) {
    const header = /^ {2}([A-Za-z_][\w-]*):\s*$/.exec(lines[index]);
    if (!header) continue;

    let end = lines.length;
    for (let scan = index + 1; scan < lines.length; scan += 1) {
      const line = lines[scan];
      if (line.trim() === '') continue;
      if (/^\s/.test(line) && !/^ {2}[A-Za-z_][\w-]*:\s*$/.test(line)) continue;
      end = scan;
      break;
    }

    found.push({
      name: header[1],
      line: index + 1,
      body: lines.slice(index, end),
      offset: index,
      runnerException: markerAbove(lines, index, RUNNER_EXCEPTION, start),
    });
    index = end - 1;
  }

  return found;
}

/** Where a job's `steps:` list begins within its own lines, or -1. */
function stepsAt(body) {
  return body.findIndex((line) => /^ {4}steps:\s*$/.test(line));
}

/** A step can begin with any YAML mapping key, or with a bare sequence marker. */
const STEP_START = /^ {6}- [A-Za-z_][\w-]*:/;
const BARE_MARKER = /^ {6}-\s*(?:#.*)?$/;
const MAPPING_KEY = /^ {8}[A-Za-z_][\w-]*:/;
const SIBLING_NAME = /^ {8}name:\s*(.+?)\s*$/m;

function opensStep(body, index) {
  if (STEP_START.test(body[index])) return true;
  if (!BARE_MARKER.test(body[index])) return false;

  for (let below = index + 1; below < body.length; below += 1) {
    const line = body[below];
    if (line.trim() === '' || /^\s*#/.test(line)) continue;
    return MAPPING_KEY.test(line);
  }

  return false;
}

/** The steps of one job, each with the comment lines written above it. */
export function jobSteps(job) {
  const at = stepsAt(job.body);
  if (at === -1) return [];

  const starts = [];
  for (let index = at + 1; index < job.body.length; index += 1) {
    if (opensStep(job.body, index)) starts.push(index);
  }

  return starts.map((start, order) => {
    const end = starts[order + 1] ?? job.body.length;
    const body = job.body.slice(start, end).join('\n');
    const name =
      /- name:\s*(.+?)\s*$/.exec(job.body[start])?.[1] ??
      SIBLING_NAME.exec(body)?.[1] ??
      (BARE_MARKER.test(job.body[start])
        ? (job.body.slice(start + 1, end).find((line) => MAPPING_KEY.test(line)) ?? job.body[start])
        : job.body[start]
      ).trim();

    return {
      name,
      line: job.line + start,
      body,
      exception: markerAbove(job.body, start, EXCEPTION, at),
    };
  });
}

/** A step cap at the mapping-key depth, including a cap that opens the step. */
function stepCap(step) {
  const found =
    /^ {8}timeout-minutes:\s*(\d+)\s*$/m.exec(step.body) ??
    /^ {6}- timeout-minutes:\s*(\d+)\s*$/m.exec(step.body);
  return found ? Number(found[1]) : null;
}

/** Commands that need the complete Node and Python font build toolchain. */
function needsFontToolchain(step) {
  return /\bnpm run (?:ci|verify|build:fonts)\b/.test(step.body);
}

/** A runner job installs every dependency its font build command spends. */
function hasFontToolchain(job, steps) {
  if (containerImage(job)) return true;

  const installed = steps.some((step) =>
    /scripts\/python\/requirements-build\.txt/.test(step.body)
  );
  const devDependencies = steps.some((step) => /\bnpm ci\b[^\n]*--include=dev\b/.test(step.body));

  return installed && devDependencies;
}

/** The job's own attributes - everything outside its `steps:` list. */
function jobAttributes(job) {
  const at = stepsAt(job.body);
  return (at === -1 ? job.body : job.body.slice(0, at)).join('\n');
}

/** The explicit image a job starts, or null when it uses the runner default. */
export function containerImage(job) {
  const attributes = jobAttributes(job);
  const inline = /^    container:\s*(\S+)\s*$/m.exec(attributes);
  if (inline) return inline[1];
  const inlineMap = /^    container:\s*\{\s*image:\s*(\S+)\s*\}\s*$/m.exec(attributes);
  if (inlineMap) return inlineMap[1];
  if (/^    container:\s*\{/m.test(attributes)) return '{inline map}';
  if (!/^    container:\s*$/m.test(attributes)) return null;
  return /^ {6}image:\s*(\S+)\s*$/m.exec(attributes)?.[1] ?? '';
}

/**
 * Steps whose individual caps can be reached before the job cap, assuming
 * every preceding step consumes its declared cap. This is diagnostic: integer
 * minute caps make the stronger rule impossible for many short jobs, but
 * hiding the dead suffix makes the policy look stronger than it is (#287).
 */
export function reachableSteps(job) {
  const limit = jobCap(job);
  if (limit === null) return [];

  let elapsed = 0;
  return jobSteps(job).filter((step) => {
    const cap = stepCap(step);
    if (cap === null || elapsed + cap > limit) return false;
    elapsed += cap;
    return true;
  });
}

export function checkWorkflowTimeouts(workflows = workflowFiles(), read = readFileSync) {
  const problems = [];

  for (const workflow of workflows) {
    const text = read(workflow, 'utf8');
    const found = jobs(text);

    if (!hasConcurrencyPolicy(workflow, text)) {
      problems.push(
        `${workflow}: needs a workflow-level \`concurrency\` group and explicit \`cancel-in-progress\` policy so overlapping or superseded commits cannot consume the shared runner by accident`
      );
    }

    if (found.length === 0) {
      problems.push(`${workflow} declares no jobs, so nothing in it is capped`);
      continue;
    }

    for (const job of found) {
      const cap = TIMEOUT.exec(jobAttributes(job));

      if (!cap) {
        problems.push(
          `${workflow}:${job.line}: job \`${job.name}\` has no \`timeout-minutes\``
        );
      } else if (Number(cap[1]) > RUNNER_CAP_MINUTES) {
        problems.push(
          `${workflow}:${job.line}: job \`${job.name}\` claims ${cap[1]} minutes, but this instance kills a job at ~180s whatever it declares (#367), so anything over ${RUNNER_CAP_MINUTES} buys no wall clock and gives up naming the step`
        );
      }

      const runner = RUNS_ON.exec(jobAttributes(job));

      const image = containerImage(job);
      if (image === '') {
        problems.push(
          `${workflow}:${job.line}: job \`${job.name}\` declares a container without an image`
        );
      } else if (image && !APPROVED_CONTAINER_IMAGES.includes(image)) {
        problems.push(
          `${workflow}:${job.line}: job \`${job.name}\` starts \`${image}\`, not an approved container image (${APPROVED_CONTAINER_IMAGES.join(', ')})`
        );
      }

      if (!runner) {
        problems.push(
          `${workflow}:${job.line}: job \`${job.name}\` declares no \`runs-on\`, so the label it gets is whatever the forge defaults to`
        );
      } else if (!APPROVED_RUNNERS.includes(runner[1]) && !job.runnerException) {
        problems.push(
          `${workflow}:${job.line}: job \`${job.name}\` runs on \`${runner[1]}\`, not an approved label (${APPROVED_RUNNERS.join(', ')}) - the long runner is reserved for Docker-image builds Lewis approved by name; write \`# runner-exception: <reason>\` above the job and record it in AGENTS.md`
        );
      }

      const steps = jobSteps(job);

      if (steps.some(needsFontToolchain) && !hasFontToolchain(job, steps)) {
        problems.push(
          `${workflow}:${job.line}: job \`${job.name}\` runs a font build command without an approved container or both \`npm ci --include=dev\` and \`scripts/python/requirements-build.txt\``
        );
      }

      if (steps.length === 0) {
        problems.push(`${workflow}:${job.line}: job \`${job.name}\` has no steps`);
      }

      // The job's cap as a number, or null when it declares none. A missing
      // job cap is already reported above; reporting each of its steps as
      // unreachable on top of that would be one defect counted twelve times.
      const jobCap = cap ? Number(cap[1]) : null;

      for (const step of steps) {
        const declared = stepCap(step);

        if (declared === null) {
          if (step.exception) continue;

          problems.push(
            `${workflow}:${step.line}: step \`${step.name}\` has no \`timeout-minutes\` - cap it, or write \`# timeout-exception: <reason>\` above it and record the reason in AGENTS.md`
          );
          continue;
        }

        if (jobCap !== null && declared >= jobCap) {
          problems.push(
            `${workflow}:${step.line}: step \`${step.name}\` caps at ${declared} minute(s) inside job \`${job.name}\`, which caps at ${jobCap} - the job cap fires first and names no step, so this cap can never report; lower it below ${jobCap}`
          );
        }
      }
    }
  }

  return problems;
}

/** The label a job declares, or null when it declares none. */
function runnerLabel(job) {
  return RUNS_ON.exec(jobAttributes(job))?.[1] ?? null;
}

/** A job's own cap as a number, or null when it declares none. */
function jobCap(job) {
  const found = TIMEOUT.exec(jobAttributes(job));
  return found ? Number(found[1]) : null;
}

/**
 * What a passing run says it covered.
 *
 * A green gate that names no number cannot say whether it walked three jobs or
 * none, and the two read identically (#369). Every line here is a coverage
 * claim: change what the walk reaches and the count moves. Returned rather
 * than printed so a test can assert the number and not just the exit code - a
 * count nothing reads is the next version of the same problem.
 *
 * Each numerator has to measure the property its own sentence names, not a
 * proxy the checker happens to guarantee (#389). Two of these three lines used
 * to substitute: the runner line counted `# runner-exception:` markers as
 * off-label jobs, so two jobs both on `ubuntu-latest` with a stale marker over
 * one of them printed `1 of 2` on a tree that passed; and the container line
 * was `containers of containers`, a claim no input could move, over a count
 * that includes a container with no image at all. Carrying an exception and
 * being off an approved label are independent, which is exactly how
 * `checkWorkflowTimeouts` treats them - so the coverage line has to as well.
 */
export function summary(workflows = workflowFiles(), read = readFileSync) {
  const allJobs = workflows.flatMap((workflow) => jobs(read(workflow, 'utf8')));

  const all = allJobs.flatMap((job) => {
    const cap = jobCap(job);
    return jobSteps(job).map((step) => ({ step, cap: stepCap(step), jobCap: cap }));
  });
  // A job that declares no cap gives its steps nothing to be below. That job is
  // already one reported defect, and the checker deliberately does not re-report
  // each of its steps on top of it, so neither does this count.
  const capped = all.filter(
    ({ cap, jobCap: within }) => cap !== null && (within === null || cap < within)
  ).length;
  const excepted = all.filter(({ step, cap }) => cap === null && step.exception !== '').length;
  // Steps the two clauses above do not speak for: uncapped and undocumented, or
  // capped at or above their job. Both are reported as problems, so this clause
  // only ever appears on a tree that already failed - but leaving the remainder
  // out of the sentence silently is the same substitution this docstring is
  // about, one subtraction further along.
  const unaccounted = all.length - capped - excepted;

  const declaredCaps = all.filter(({ cap }) => cap !== null).length;
  const reachable = allJobs.reduce((count, job) => count + reachableSteps(job).length, 0);
  const dead = declaredCaps - reachable;

  const onLabel = allJobs.filter((job) => APPROVED_RUNNERS.includes(runnerLabel(job))).length;
  const excepting = allJobs.filter((job) => job.runnerException !== '').length;

  const images = allJobs.map(containerImage).filter((image) => image !== null);
  const approved = images.filter((image) => APPROVED_CONTAINER_IMAGES.includes(image)).length;

  return [
    `Workflow timeouts: ${capped} step(s) across ${workflows.length} workflows carry a cap strictly below their job's` +
      (excepted > 0 ? `, ${excepted} documented exception(s)` : ', no exceptions') +
      (unaccounted > 0 ? `, ${unaccounted} step(s) neither.` : '.'),
    `Workflow runners: ${onLabel} of ${allJobs.length} job(s) on an approved label (${APPROVED_RUNNERS.join(', ')})` +
      (excepting > 0 ? `, ${excepting} documented exception(s).` : ', no exceptions.'),
    `Workflow containers: ${approved} of ${images.length} job container(s) start an approved image (${APPROVED_CONTAINER_IMAGES.join(', ')}); ${allJobs.length - images.length} job(s) on the runner default.`,
    `Workflow cap reachability: ${reachable} of ${declaredCaps} declared step cap(s) reachable under cumulative job caps; ${dead} dead cap(s).`,
  ];
}

export function isDirectRun(argv = process.argv) {
  return argv[1]?.endsWith('check-workflow-timeouts.mjs') ?? false;
}

if (isDirectRun()) {
  const workflows = workflowFiles();
  const problems = checkWorkflowTimeouts(workflows);

  if (problems.length > 0) {
    console.error(problems.join('\n'));
    console.error(`\n${problems.length} workflow policy problem(s).`);
    process.exit(1);
  }

  for (const line of summary(workflows)) console.log(line);
}

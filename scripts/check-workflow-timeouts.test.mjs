import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  APPROVED_CONTAINER_IMAGES,
  APPROVED_RUNNERS,
  RUNNER_CAP_MINUTES,
  checkWorkflowTimeouts,
  reachableSteps,
  jobSteps,
  jobs,
  summary,
  workflowFiles,
} from './check-workflow-timeouts.mjs';

/** A reader that serves one workflow from memory, so no test writes a file. */
function reading(contents, { concurrency = true } = {}) {
  const prefix = concurrency
    ? ['concurrency:', '  group: test-${{ github.workflow }}-${{ github.ref }}', '  cancel-in-progress: true']
    : [];
  return () => [...prefix, ...contents].join('\n');
}

function job(name, attributes, ...steps) {
  return ['jobs:', `  ${name}:`, '    runs-on: ubuntu-latest', ...attributes, '    steps:', ...steps.flat()];
}

/** A job on `label`, with whatever comment lines belong directly above its key. */
function jobOn(label, above = []) {
  return [
    'jobs:',
    ...above,
    '  build:',
    `    runs-on: ${label}`,
    ...CAPPED_JOB,
    '    steps:',
    ...step('One'),
  ];
}

const CAPPED_JOB = ['    timeout-minutes: 2'];

function step(name, ...extra) {
  return [`      - name: ${name}`, '        timeout-minutes: 1', '        run: echo hi', ...extra];
}

function uncapped(name) {
  return [`      - name: ${name}`, '        run: echo hi'];
}

describe('checkWorkflowTimeouts', () => {
  it('accepts a workflow whose job and every step carry a cap', () => {
    const read = reading(job('build', CAPPED_JOB, step('One'), step('Two')));

    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read), []);
  });

  it('rejects a workflow that lets superseded commits overlap', () => {
    const read = reading(job('build', CAPPED_JOB, step('One')), { concurrency: false });

    assert.match(checkWorkflowTimeouts(['w.yml'], read)[0], /explicit `cancel-in-progress` policy/);
  });

  it('rejects a workflow that explicitly keeps superseded commits running', () => {
    const read = () => [
      'concurrency:',
      '  group: test-${{ github.workflow }}-${{ github.ref }}',
      '  cancel-in-progress: false',
      ...job('build', CAPPED_JOB, step('One')),
    ].join('\n');

    assert.match(checkWorkflowTimeouts(['w.yml'], read)[0], /explicit `cancel-in-progress` policy/);
  });

  it('accepts the documented non-cancelling policy for a release publish', () => {
    const read = () => [
      '# concurrency-exception: release publishes cannot be cancelled safely',
      'concurrency:',
      '  group: publish-${{ github.ref }}',
      '  cancel-in-progress: false',
      ...job('publish', CAPPED_JOB, step('One')),
    ].join('\n');

    assert.deepEqual(checkWorkflowTimeouts(['publish.yml'], read), []);
  });

  it('rejects the release exception in any non-publish workflow', () => {
    const read = () => [
      '# concurrency-exception: release publishes cannot be cancelled safely',
      'concurrency:',
      '  group: build-${{ github.ref }}',
      '  cancel-in-progress: false',
      ...job('build', CAPPED_JOB, step('One')),
    ].join('\n');

    assert.match(checkWorkflowTimeouts(['build.yml'], read)[0], /explicit `cancel-in-progress` policy/);
  });

  it('rejects a font build job without its complete toolchain', () => {
    const read = reading(
      job('publish', CAPPED_JOB, [
        '      - name: Install dependencies',
        '        timeout-minutes: 1',
        '        run: npm ci',
      ], [
        '      - name: Run CI',
        '        timeout-minutes: 1',
        '        run: npm run ci',
      ])
    );

    assert.match(checkWorkflowTimeouts(['publish.yml'], read)[0], /font build command/);
  });

  // The rejecting case above is short both halves at once, so it stays red with
  // either half of the check alone. These two are short exactly one: the Python
  // tools without the dev dependencies, and the reverse.
  it('rejects a font build job that installs the Python tools but omits dev dependencies', () => {
    const read = reading(
      job('publish', CAPPED_JOB, [
        '      - name: Install Python font build tools',
        '        timeout-minutes: 1',
        '        run: pip3 install -r scripts/python/requirements-build.txt',
      ], [
        '      - name: Install dependencies',
        '        timeout-minutes: 1',
        '        run: npm ci',
      ], [
        '      - name: Run CI',
        '        timeout-minutes: 1',
        '        run: npm run ci',
      ])
    );

    assert.match(checkWorkflowTimeouts(['publish.yml'], read)[0], /font build command/);
  });

  it('rejects a font build job that installs dev dependencies but omits the Python tools', () => {
    const read = reading(
      job('publish', CAPPED_JOB, [
        '      - name: Install dependencies',
        '        timeout-minutes: 1',
        '        run: npm ci --include=dev',
      ], [
        '      - name: Run CI',
        '        timeout-minutes: 1',
        '        run: npm run ci',
      ])
    );

    assert.match(checkWorkflowTimeouts(['publish.yml'], read)[0], /font build command/);
  });

  it('accepts a runner job that installs the Python tools and dev dependencies before CI', () => {
    const read = reading(
      job('publish', CAPPED_JOB, [
        '      - name: Install Python font build tools',
        '        timeout-minutes: 1',
        '        run: pip3 install -r scripts/python/requirements-build.txt',
      ], [
        '      - name: Install dependencies',
        '        timeout-minutes: 1',
        '        run: npm ci --include=dev',
      ], [
        '      - name: Run CI',
        '        timeout-minutes: 1',
        '        run: npm run ci',
      ])
    );

    assert.deepEqual(checkWorkflowTimeouts(['publish.yml'], read), []);
  });

  // The container case below runs `build:fonts`, but it is an accepting case:
  // it stays green when that command stops counting as a font build. Each
  // command the policy names needs a bare-runner job that has to go red.
  for (const command of ['npm run ci', 'npm run verify', 'npm run build:fonts']) {
    it(`rejects a bare-runner job that runs \`${command}\` with no toolchain`, () => {
      const read = reading(
        job('publish', CAPPED_JOB, [
          `      - name: Run ${command}`,
          '        timeout-minutes: 1',
          `        run: ${command}`,
        ])
      );

      assert.match(checkWorkflowTimeouts(['publish.yml'], read)[0], /font build command/);
    });
  }

  it('accepts a font build job in the approved container', () => {
    const read = reading([
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 2',
      `    container: { image: ${APPROVED_CONTAINER_IMAGES[0]} }`,
      '    steps:',
      ...step('Build fonts', '        run: npm run build:fonts'),
    ]);

    assert.deepEqual(checkWorkflowTimeouts(['build.yml'], read), []);
  });

  it('rejects an arbitrary job-level container image', () => {
    const read = reading([
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 2',
      '    container:',
      '      image: docker.io/library/alpine:latest',
      '    steps:',
      ...step('One'),
    ]);
    assert.match(checkWorkflowTimeouts(['w.yml'], read)[0], /not an approved container image/);
  });

  it('rejects an arbitrary inline-map container image', () => {
    const read = reading([
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 2',
      '    container: { image: docker.io/library/alpine:latest }',
      '    steps:',
      ...step('One'),
    ]);
    assert.match(checkWorkflowTimeouts(['w.yml'], read)[0], /not an approved container image/);
  });

  it('accepts the explicitly approved inline-map container image', () => {
    const read = reading([
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 2',
      `    container: { image: ${APPROVED_CONTAINER_IMAGES[0]} }`,
      '    steps:',
      ...step('One'),
    ]);
    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read), []);
  });

  it('rejects a container declared without an image', () => {
    const read = reading([
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 2',
      '    container:',
      '    steps:',
      ...step('One'),
    ]);
    assert.match(checkWorkflowTimeouts(['w.yml'], read)[0], /declares a container without an image/);
  });

  it('accepts the explicitly approved container image', () => {
    const read = reading([
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 2',
      '    container:',
      `      image: ${APPROVED_CONTAINER_IMAGES[0]}`,
      '    steps:',
      ...step('One'),
    ]);
    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read), []);
  });

  it('names the step that has no cap, not just the workflow', () => {
    const read = reading(job('build', CAPPED_JOB, step('One'), uncapped('Upload showcase')));
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /Upload showcase/);
    assert.match(problems[0], /timeout-minutes/);
  });

  it('reports every uncapped step rather than stopping at the first', () => {
    const read = reading(job('build', CAPPED_JOB, uncapped('One'), uncapped('Two')));

    assert.equal(checkWorkflowTimeouts(['w.yml'], read).length, 2);
  });

  it('reports a job with no cap of its own', () => {
    const read = reading(job('build', [], step('One')));
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /job `build` has no `timeout-minutes`/);
  });

  /**
   * The point of the cap is to fire before the runner does. A job that asks
   * for more than the runner allows reads as covered and is not.
   */
  it('rejects a job cap above the runner cap', () => {
    const read = reading(job('build', ['    timeout-minutes: 10'], step('One')));
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /claims 10 minutes/);
    assert.match(problems[0], new RegExp(`anything over ${RUNNER_CAP_MINUTES}`));
  });

  /**
   * The message has to say *why* the number is refused, and the why is a
   * measurement rather than a runner setting: probe run 6378 declared 6
   * minutes and died at 179.96 s all the same (#367). "The runner kills it at
   * three" was the old wording, and a reader who believed it would conclude
   * that declaring more is what buys more - which is the one thing it does
   * not do.
   */
  it('says the kill is the instance, not the number the job declared', () => {
    const read = reading(job('build', ['    timeout-minutes: 10'], step('One')));
    const [problem] = checkWorkflowTimeouts(['w.yml'], read);

    assert.match(problem, /~180s whatever it declares/);
    assert.doesNotMatch(problem, /the runner kills it at/);
  });

  /**
   * `RUNNER_CAP_MINUTES` is a policy number that has to stay at or below the
   * measured ceiling to mean anything. At 3 it leaves 0.0 s of slack over
   * 180 s; at 4 a job would reach the instance kill with its declared cap
   * still unspent, and the `cancelled` would name no step - the exact failure
   * this gate exists to prevent.
   */
  it('keeps the declared cap within the measured 180s ceiling', () => {
    const MEASURED_CEILING_SECONDS = 180;

    assert.ok(
      RUNNER_CAP_MINUTES * 60 <= MEASURED_CEILING_SECONDS,
      `RUNNER_CAP_MINUTES is ${RUNNER_CAP_MINUTES}, which is ${RUNNER_CAP_MINUTES * 60}s against a measured ceiling of ${MEASURED_CEILING_SECONDS}s`
    );
  });

  it('accepts an uncapped step that says why on the line above it', () => {
    const read = reading(
      job('build', CAPPED_JOB, [
        '      # timeout-exception: waits on a human approval gate',
        '      - name: Await approval',
        '        run: ./await.sh',
      ])
    );

    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read), []);
  });

  it('does not accept a bare comment as an exception', () => {
    const read = reading(
      job('build', CAPPED_JOB, ['      # this one is slow', '      - name: Slow', '        run: ./slow.sh'])
    );

    assert.equal(checkWorkflowTimeouts(['w.yml'], read).length, 1);
  });

  /**
   * A marker separated from its step by a blank line belongs to whatever is
   * above it, so it must not reach down and excuse the next step.
   */
  it('does not let an exception carry across a blank line', () => {
    const read = reading(
      job('build', CAPPED_JOB, [
        '      # timeout-exception: applies to something else',
        '',
        '      - name: Slow',
        '        run: ./slow.sh',
      ])
    );

    assert.equal(checkWorkflowTimeouts(['w.yml'], read).length, 1);
  });

  for (const opener of ['id: probe', 'if: always()', 'env:', 'with:']) {
    it(`sees an uncapped step whose first key is \`${opener.split(':')[0]}\``, () => {
      const read = reading(
        job('build', CAPPED_JOB, step('One'), [
          `      - ${opener}`,
          '        name: Hidden',
          '        run: ./hidden.sh',
        ])
      );
      const problems = checkWorkflowTimeouts(['w.yml'], read);

      assert.equal(problems.length, 1);
      assert.match(problems[0], /step `Hidden` has no `timeout-minutes`/);
    });
  }

  it('sees a cap written as a step’s first key', () => {
    const read = reading(
      job('build', CAPPED_JOB, [
        '      - timeout-minutes: 1',
        '        name: Hidden',
        '        run: ./hidden.sh',
      ])
    );

    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read), []);
  });

  it('does not read a needs entry below steps as a step', () => {
    const read = reading([
      ...job('build', CAPPED_JOB, step('One')),
      '    needs:',
      '      - package-artifact',
    ]);

    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read), []);
  });

  it('sees an uncapped step whose sequence marker stands alone', () => {
    const read = reading(
      job('build', CAPPED_JOB, step('One'), [
        '      -',
        '        # A valid YAML mapping can start below the marker.',
        '        id: probe',
        '        name: Hidden',
        '        run: ./hidden.sh',
      ])
    );
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /step `Hidden` has no `timeout-minutes`/);
  });

  it('sees an uncapped step whose bare marker has an inline comment', () => {
    const read = reading(
      job('build', CAPPED_JOB, step('One'), [
        '      - # A valid YAML mapping can start below the marker.',
        '        id: probe',
        '        name: Hidden',
        '        run: ./hidden.sh',
      ])
    );
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /step `Hidden` has no `timeout-minutes`/);
  });

  it('does not read a bare needs entry as a step', () => {
    const read = reading([
      ...job('build', CAPPED_JOB, step('One')),
      '    needs:',
      '      -',
      '    if: always()',
    ]);

    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read), []);
  });

  /**
   * Every other assertion about labels reads `APPROVED_RUNNERS` back, so the
   * suite says the gate is consistent with itself and nothing says which labels
   * the policy actually approves. Adding a long label to that array is the one
   * edit that grants this repo the exception AGENTS.md reserves for a
   * Lewis-approved Docker-image build, and it is a one-line edit that no
   * fixture reaches. This test holds the value, not the variable.
   */
  it('approves exactly the short runner label, and nothing longer', () => {
    assert.deepEqual(APPROVED_RUNNERS, ['ubuntu-latest']);
  });

  /**
   * The three-minute cap is a property of the runner, not of the YAML. Moving a
   * job to a longer label is the one edit that makes an overlong job pass
   * without splitting it, which is exactly what the policy forbids.
   */
  it('rejects a job on an unapproved runner label', () => {
    const problems = checkWorkflowTimeouts(['w.yml'], reading(jobOn('ubuntu-latest-10min')));

    assert.equal(problems.length, 1);
    assert.match(problems[0], /runs on `ubuntu-latest-10min`/);
    assert.match(problems[0], new RegExp(APPROVED_RUNNERS.join(', ')));
  });

  it('accepts an unapproved label that says why on the line above the job', () => {
    const read = reading(
      jobOn('ubuntu-latest-10min', ['  # runner-exception: Lewis-approved runner-image Docker build'])
    );

    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read), []);
  });

  it('does not accept a bare comment above the job as a runner exception', () => {
    const read = reading(jobOn('ubuntu-latest-10min', ['  # this one is slow']));

    assert.equal(checkWorkflowTimeouts(['w.yml'], read).length, 1);
  });

  it('does not let a runner exception carry across a blank line', () => {
    const read = reading(
      jobOn('ubuntu-latest-10min', ['  # runner-exception: belongs to something else', ''])
    );

    assert.equal(checkWorkflowTimeouts(['w.yml'], read).length, 1);
  });

  /**
   * A `runs-on` inside a step is the step's, and there is no such key - but a
   * job whose label is missing entirely takes whatever the forge defaults to,
   * which is not a decision anyone made.
   */
  it('reports a job with no runs-on at all', () => {
    const read = reading(['jobs:', '  build:', ...CAPPED_JOB, '    steps:', ...step('One')]);
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /declares no `runs-on`/);
  });

  it('reports a workflow that declares no jobs', () => {
    const read = reading(['name: Nothing', 'on: push']);
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /declares no jobs/);
  });

  it('reports a job that declares no steps', () => {
    const read = reading(['jobs:', '  build:', '    runs-on: ubuntu-latest', '    timeout-minutes: 2', '    steps:']);

    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read).map((p) => /has no steps/.test(p)), [true]);
  });
});

describe('jobs', () => {
  it('separates sibling jobs and keeps each one whole', () => {
    const found = jobs(
      [
        'jobs:',
        '  build:',
        '    timeout-minutes: 3',
        '    steps:',
        '      - name: One',
        '        run: a',
        '  ocr:',
        '    timeout-minutes: 3',
        '    steps:',
        '      - name: Two',
        '        run: b',
      ].join('\n')
    );

    assert.deepEqual(found.map((entry) => entry.name), ['build', 'ocr']);
    assert.deepEqual(found.map((entry) => jobSteps(entry).map((s) => s.name)), [['One'], ['Two']]);
  });

  /**
   * A cap that lives inside a step is that step's, not the job's. Reading the
   * job's whole body for `timeout-minutes` would let one capped step vouch for
   * an uncapped job.
   */
  it('does not read a step cap as the job cap', () => {
    const read = reading(job('build', [], step('One')));
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.deepEqual(problems.map((p) => /job `build` has no/.test(p)), [true]);
  });
});

/**
 * A step cap only reports if it can fire before the job cap does (#287).
 *
 * The job cap here is 3 throughout rather than the 2 the other blocks use,
 * because 3 is the policy cap and the boundary these tests are about is the
 * one between "below" and "at" - a rule written as `>` instead of `>=` passes
 * every test that only ever compares numbers two apart.
 */
describe('a step cap that cannot fire before its job cap', () => {
  const JOB_CAP_3 = ['    timeout-minutes: 3'];

  /** A step whose own cap is `minutes`. */
  function capped(name, minutes) {
    return [`      - name: ${name}`, `        timeout-minutes: ${minutes}`, '        run: echo hi'];
  }

  it('accepts a step cap strictly below the job cap', () => {
    const read = reading(job('build', JOB_CAP_3, capped('One', 2), capped('Two', 1)));

    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read), []);
  });

  it('rejects a step cap equal to the job cap', () => {
    const read = reading(job('build', JOB_CAP_3, capped('Render specimens', 3)));
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /Render specimens/);
    assert.match(problems[0], /can never report/);
  });

  it('rejects a step cap above the job cap', () => {
    const read = reading(job('build', JOB_CAP_3, capped('Render specimens', 5)));
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /Render specimens/);
  });

  /**
   * Both numbers and the job name, because the fix is to lower one of two caps
   * and a message naming neither leaves the reader to go and look them up.
   */
  it('names the step cap, the job cap and the job', () => {
    const read = reading(job('build', JOB_CAP_3, capped('Render specimens', 4)));
    const [problem] = checkWorkflowTimeouts(['w.yml'], read);

    assert.match(problem, /caps at 4 minute\(s\)/);
    assert.match(problem, /job `build`, which caps at 3/);
    assert.match(problem, /lower it below 3/);
  });

  /** Reports the step it is about, not every step in the job. */
  it('reports only the steps whose caps cannot fire', () => {
    const read = reading(
      job('build', JOB_CAP_3, capped('One', 1), capped('Two', 3), capped('Three', 2), capped('Four', 9))
    );
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.deepEqual(problems.map((p) => /step `(\w+)`/.exec(p)[1]), ['Two', 'Four']);
  });

  /**
   * An uncapped step has no cap to be unreachable. Reporting both would count
   * one defect twice and the second message would ask for a number to be
   * lowered that is not written anywhere.
   */
  it('reports an uncapped step once, as uncapped', () => {
    const read = reading(job('build', JOB_CAP_3, uncapped('Upload showcase')));
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /has no `timeout-minutes`/);
  });

  /** A documented exception is exempt from this rule too - it has no cap. */
  it('leaves a documented exception alone', () => {
    const read = reading(
      job('build', JOB_CAP_3, ['      # timeout-exception: waits on a human', ...uncapped('Approve')])
    );

    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read), []);
  });

  /**
   * A job with no cap is one problem, not one per step. Treating the missing
   * cap as 0 would make every step in it unreachable and bury the job line
   * that is the actual fix.
   */
  it('does not report unreachable steps in a job that declares no cap', () => {
    const read = reading(job('build', [], capped('One', 9), capped('Two', 9)));
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /job `build` has no/);
  });

  /**
   * The `continue` after the uncapped-step report is load-bearing, and only at
   * one value. `null >= 3` is `false`, so for every job cap this repository
   * writes the comparison below already declines an uncapped step - but
   * `null >= 0` is `true`, and `timeout-minutes: 0` is an integer the job rule
   * accepts. Without the `continue`, that job's uncapped steps are each
   * reported twice, the second time asking the reader to lower a cap that is
   * not written anywhere.
   */
  it('reports an uncapped step once even under a job capped at zero', () => {
    const read = reading(job('build', ['    timeout-minutes: 0'], uncapped('Upload showcase')));
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /has no `timeout-minutes`/);
  });

  /**
   * `- timeout-minutes: 3` opens the step at the sequence marker rather than
   * at the mapping-key depth. `stepCap` reads both spellings and so must this
   * rule, or the one form that is harder to spot is the one that escapes.
   */
  it('reads a cap that opens the step', () => {
    const read = reading(
      job('build', JOB_CAP_3, ['      - timeout-minutes: 3', '        name: Render', '        run: echo hi'])
    );
    const problems = checkWorkflowTimeouts(['w.yml'], read);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /can never report/);
  });
});

describe('workflowFiles', () => {
  it('globs the directory so a new workflow arrives already covered', () => {
    const files = workflowFiles('.forgejo/workflows', () => ['b.yml', 'a.yaml', 'README.md']);

    assert.deepEqual(files, ['.forgejo/workflows/a.yaml', '.forgejo/workflows/b.yml']);
  });
});

/**
 * The green path. Exit 0 is what a gate that walked every job prints and what
 * a gate that walked nothing prints, so these numbers are the only part of a
 * passing run that carries information (#369) - and a count nothing asserts is
 * the next version of the same gap.
 */
describe('summary', () => {
  it('counts the jobs that start a container and the ones on the runner default', () => {
    const read = reading([
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      ...CAPPED_JOB,
      `    container: ${APPROVED_CONTAINER_IMAGES[0]}`,
      '    steps:',
      ...step('One'),
      '  publish:',
      '    runs-on: ubuntu-latest',
      ...CAPPED_JOB,
      '    steps:',
      ...step('Two'),
    ]);

    assert.deepEqual(summary(['w.yml'], read), [
      "Workflow timeouts: 2 step(s) across 1 workflows carry a cap strictly below their job's, no exceptions.",
      `Workflow runners: 2 of 2 job(s) on an approved label (${APPROVED_RUNNERS.join(', ')}), no exceptions.`,
      `Workflow containers: 1 of 1 job container(s) start an approved image (${APPROVED_CONTAINER_IMAGES.join(', ')}); 1 job(s) on the runner default.`,
      'Workflow cap reachability: 2 of 2 declared step cap(s) reachable under cumulative job caps; 0 dead cap(s).',
    ]);
  });

  it('says zero of zero when no job declares a container', () => {
    const read = reading(job('build', CAPPED_JOB, step('One')));

    assert.equal(
      summary(['w.yml'], read)[2],
      `Workflow containers: 0 of 0 job container(s) start an approved image (${APPROVED_CONTAINER_IMAGES.join(', ')}); 1 job(s) on the runner default.`
    );
  });

  /**
   * A container declared as a map over several lines is the spelling this
   * repository actually uses; counting only the inline form would report 0 of 0
   * on `build.yml` and read as "there are none".
   */
  it('counts a container declared as a block mapping', () => {
    const read = reading([
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      ...CAPPED_JOB,
      '    container:',
      `      image: ${APPROVED_CONTAINER_IMAGES[0]}`,
      '    steps:',
      ...step('One'),
    ]);

    assert.match(summary(['w.yml'], read)[2], /^Workflow containers: 1 of 1 /);
  });

  /**
   * The one case in #389 where the printed number was false on a tree the gate
   * calls green. Both jobs are on an approved label; only the marker differs.
   * Counting markers as off-label jobs reported `1 of 2`, so the assertion has
   * to hold the numerator and the exception clause at once - either alone is
   * satisfied by the wrong arithmetic.
   */
  it('counts a job on an approved label as on it, marker or no marker', () => {
    const read = reading([
      'jobs:',
      '  # runner-exception: left behind when the job moved back to ubuntu-latest',
      '  build:',
      '    runs-on: ubuntu-latest',
      ...CAPPED_JOB,
      '    steps:',
      ...step('One'),
      '  publish:',
      '    runs-on: ubuntu-latest',
      ...CAPPED_JOB,
      '    steps:',
      ...step('Two'),
    ]);

    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read), []);
    assert.equal(
      summary(['w.yml'], read)[1],
      `Workflow runners: 2 of 2 job(s) on an approved label (${APPROVED_RUNNERS.join(', ')}), 1 documented exception(s).`
    );
  });

  /**
   * And the mirror: a job genuinely off the label, with the marker that excuses
   * it. The numerator has to drop even though the tree stays green, or the two
   * cases together are just "2 of 2" twice.
   */
  it('counts an excused off-label job as off the label', () => {
    const read = reading(
      jobOn('ubuntu-latest-10min', ['  # runner-exception: Lewis-approved runner-image Docker build'])
    );

    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], read), []);
    assert.equal(
      summary(['w.yml'], read)[1],
      `Workflow runners: 0 of 1 job(s) on an approved label (${APPROVED_RUNNERS.join(', ')}), 1 documented exception(s).`
    );
  });

  /**
   * `containers of containers` could not move; these two can. A container with
   * no image at all is the second one, because `containerImage` returns `''`
   * there and `''` is not an approved image either.
   */
  it('does not count an unapproved image among the approved ones', () => {
    const read = reading([
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      ...CAPPED_JOB,
      '    container:',
      '      image: alpine:3.20',
      '    steps:',
      ...step('One'),
    ]);

    assert.equal(checkWorkflowTimeouts(['w.yml'], read).length, 1);
    assert.match(summary(['w.yml'], read)[2], /^Workflow containers: 0 of 1 /);
  });

  it('does not count a container with no image among the approved ones', () => {
    const read = reading([
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      ...CAPPED_JOB,
      '    container:',
      '    steps:',
      ...step('One'),
    ]);

    assert.equal(checkWorkflowTimeouts(['w.yml'], read).length, 1);
    assert.match(summary(['w.yml'], read)[2], /^Workflow containers: 0 of 1 /);
  });

  /**
   * The step line says "strictly below their job's". A cap equal to the job's is
   * a cap that can never report - the defect the checker's own rule exists for -
   * so it cannot be counted on the satisfied side.
   */
  it('does not count a step cap equal to its job cap as strictly below', () => {
    const read = reading([
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 2',
      '    steps:',
      '      - name: One',
      '        timeout-minutes: 2',
      '        run: echo hi',
      ...step('Two'),
    ]);

    assert.equal(checkWorkflowTimeouts(['w.yml'], read).length, 1);
    assert.equal(
      summary(['w.yml'], read)[0],
      "Workflow timeouts: 1 step(s) across 1 workflows carry a cap strictly below their job's, no exceptions, 1 step(s) neither."
    );
  });

  /**
   * An uncapped step counts as an exception only when it carries the marker that
   * documents it. Deriving the clause by subtraction called an undocumented one
   * "documented".
   */
  it('counts an uncapped step as an exception only when it is documented', () => {
    const documented = reading(
      job('build', CAPPED_JOB, step('One'), [
        '      # timeout-exception: waits on a human',
        ...uncapped('Two'),
      ])
    );
    const not = reading(job('build', CAPPED_JOB, step('One'), uncapped('Two')));

    assert.deepEqual(checkWorkflowTimeouts(['w.yml'], documented), []);
    assert.equal(
      summary(['w.yml'], documented)[0],
      "Workflow timeouts: 1 step(s) across 1 workflows carry a cap strictly below their job's, 1 documented exception(s)."
    );

    assert.equal(checkWorkflowTimeouts(['w.yml'], not).length, 1);
    assert.equal(
      summary(['w.yml'], not)[0],
      "Workflow timeouts: 1 step(s) across 1 workflows carry a cap strictly below their job's, no exceptions, 1 step(s) neither."
    );
  });
});

describe('reachableSteps', () => {
  it('stops at the first step whose cumulative caps reach the job cap', () => {
    const parsed = jobs([
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 3',
      '    steps:',
      '      - name: One',
      '        timeout-minutes: 1',
      '        run: echo one',
      '      - name: Two',
      '        timeout-minutes: 1',
      '        run: echo two',
      '      - name: Three',
      '        timeout-minutes: 1',
      '        run: echo three',
      '      - name: Four',
      '        timeout-minutes: 1',
      '        run: echo four',
    ].join('\n'));

    assert.equal(parsed.length, 1);
    assert.deepEqual(reachableSteps(parsed[0]).map(({ name }) => name), [
      'One',
      'Two',
      'Three',
    ]);
  });
});

describe('this repository', () => {
  it('caps every job and step in every workflow, on an approved runner', () => {
    assert.deepEqual(checkWorkflowTimeouts(), []);
  });

  /**
   * The count the live workflows produce, asserted rather than printed. Three
   * container jobs is what #357 landed; a walk that stopped reading would say
   * a smaller number here and this test is where it fails.
   */
  it('reports the three container jobs its workflows declare', () => {
    assert.match(summary()[2], /^Workflow containers: 3 of 3 /);
  });

  it('reports cumulative reachable and dead caps for the live workflows', () => {
    assert.match(summary()[3], /^Workflow cap reachability: 12 of 65 declared step cap\(s\) reachable under cumulative job caps; 53 dead cap\(s\)\.$/);
  });
});

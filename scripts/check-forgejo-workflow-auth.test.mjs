import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  checkRegistryDelivery,
  checkWorkflowAuth,
  checkoutRepository,
  containerCredentials,
  credentialTargets,
  isDirectRun,
  joinContinuations,
  readIdentity,
  requirementsFor,
  steps,
  summary,
  unlistedWorkflows,
  withoutComments,
} from './check-forgejo-workflow-auth.mjs';

function write(contents) {
  const root = mkdtempSync(join(tmpdir(), 'font-forgejo-auth-'));
  const path = join(root, 'workflow.yml');

  writeFileSync(path, contents.join('\n'));
  return path;
}

/**
 * The problems, in order, each named by a fragment of what it says.
 *
 * Asserted as a whole list rather than with a `some` search, so a rule that
 * starts reporting a *second* problem alongside the expected one fails here
 * instead of passing quietly.
 */
function assertProblems(problems, fragments) {
  assert.deepEqual(
    problems.map(() => true),
    fragments.map(() => true),
    `expected ${fragments.length} problem(s), got:\n${problems.join('\n')}`
  );

  for (const [index, fragment] of fragments.entries()) {
    assert.ok(
      problems[index].includes(fragment),
      `problem ${index} does not mention "${fragment}":\n${problems[index]}`
    );
  }
}

const CHECKOUT = [
  '      - name: Checkout',
  '        uses: actions/checkout@v4',
  '        with:',
  '          token: ${{ secrets.PUSH_TOKEN }}',
];

function install(authenticated) {
  return [
    '      - name: Install dependencies',
    ...(authenticated
      ? [
          '        env:',
          '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        ]
      : []),
    '        run: npm ci',
  ];
}

function workflow(...body) {
  return ['jobs:', '  build:', '    steps:', ...body.flat()];
}

describe('checkWorkflowAuth', () => {
  it('accepts a workflow whose every checkout and install step carries its token', () => {
    const path = write(workflow(CHECKOUT, install(true)));

    assert.deepEqual(checkWorkflowAuth([path]), []);
  });

  it('rejects a container with a literal password', () => {
    const path = write([
      'jobs:',
      '  build:',
      '    container:',
      '      image: git.lewismoten.com/kognabo/runner-image:php-8.5-node-26',
      '      credentials:',
      '        username: ${{ github.actor }}',
      '        password: hunter2-not-a-secret',
      '    steps:',
      ...CHECKOUT,
      ...install(true),
    ]);

    assertProblems(checkWorkflowAuth([path]), ['container credentials need password']);
  });

  it('rejects container credentials without an image', () => {
    const path = write([
      'jobs:',
      '  build:',
      '    container:',
      '      credentials:',
      '        username: ${{ github.actor }}',
      '        password: ${{ secrets.PACKAGE_TOKEN }}',
      '    steps:',
      ...CHECKOUT,
      ...install(true),
    ]);

    assertProblems(checkWorkflowAuth([path]), ['container has no image']);
  });

  /**
   * Not "container has no image" - that is the answer for a container this
   * gate read. This one it could not read, and saying so is the difference
   * between a rule that ran and a rule that was skipped (#369).
   */
  it('rejects a container it cannot read rather than passing it', () => {
    const path = write([
      'jobs:',
      '  build:',
      '    container:',
      '      - image: git.lewismoten.com/kognabo/runner-image:php-8.5-node-26',
      '    steps:',
      ...CHECKOUT,
      ...install(true),
    ]);

    assertProblems(checkWorkflowAuth([path]), ["cannot read this job's container"]);
  });

  it('rejects a container with a literal username', () => {
    const path = write([
      'jobs:',
      '  build:',
      '    container:',
      '      image: git.lewismoten.com/kognabo/runner-image:php-8.5-node-26',
      '      credentials:',
      '        username: wrencalloway',
      '        password: ${{ secrets.PACKAGE_TOKEN }}',
      '    steps:',
      ...CHECKOUT,
      ...install(true),
    ]);

    assertProblems(checkWorkflowAuth([path]), ['container credentials need an expression username']);
  });

  it('accepts a container whose password is the package secret', () => {
    const path = write([
      'jobs:',
      '  build:',
      '    container:',
      '      image: git.lewismoten.com/kognabo/runner-image:php-8.5-node-26',
      '      credentials:',
      '        username: ${{ github.actor }}',
      '        password: ${{ secrets.PACKAGE_TOKEN }}',
      '    steps:',
      ...CHECKOUT,
      ...install(true),
    ]);

    assert.deepEqual(checkWorkflowAuth([path]), []);
  });

  it('rejects malformed YAML instead of guessing at workflow structure', () => {
    const path = write(
      workflow([
        '      - name: Checkout',
        '        uses: actions/checkout@v4',
        '        uses: actions/checkout@v5',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), ['is not valid YAML']);
  });

  it('rejects a checkout that relies on anonymous repository access', () => {
    const path = write(
      workflow(
        ['      - name: Checkout', '        uses: actions/checkout@v4'],
        install(true)
      )
    );

    assertProblems(checkWorkflowAuth([path]), [
      'checks out repository content without PUSH_TOKEN',
    ]);
  });

  /**
   * The whole point of walking steps: a file-wide "does the literal appear"
   * assertion passes here, because the first install still carries it. This
   * repo really does run `npm ci` in three separate workflows, and it was the
   * odd one out - `publish.yml`'s - that had no token.
   */
  it('names the second install step when only the first was authenticated', () => {
    const path = write(workflow(CHECKOUT, install(true), install(false)));
    const problems = checkWorkflowAuth([path]);

    assertProblems(problems, ['without PACKAGE_TOKEN']);
    assert.ok(problems[0].includes(`${path}:12:`), problems[0]);
  });

  it('rejects a registry read that is not an install', () => {
    const path = write(
      workflow(CHECKOUT, install(true), [
        '      - name: Fail if package version is already published',
        '        run: npm view "@kognabo/font@1.2.3" version',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'reaches the Forgejo package registry without PACKAGE_TOKEN',
    ]);
  });

  /**
   * A step can talk to two things. First-match-wins would report whichever
   * rule happened to be written first and stay silent about the other.
   */
  it('reports every requirement a single step misses', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Restore and install',
        '        uses: actions/checkout@v4',
        '        run: npm ci',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'without PUSH_TOKEN',
      'without PACKAGE_TOKEN',
    ]);
  });

  it('rejects an explicitly anonymous registry', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        env:',
        "          NODE_AUTH_TOKEN: ''",
        '        run: npm ci',
      ])
    );

    assert.ok(
      checkWorkflowAuth([path]).includes(
        `${path} still permits anonymous registry access`
      )
    );
  });

  it('rejects an empty NODE_AUTH_TOKEN written as a bare key', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        env:',
        '          NODE_AUTH_TOKEN:',
        '        run: npm ci',
      ])
    );

    assert.ok(
      checkWorkflowAuth([path]).includes(
        `${path} still permits anonymous registry access`
      )
    );
  });

  it('does not read an authenticated token as an anonymous one', () => {
    assert.deepEqual(
      checkWorkflowAuth([write(workflow(CHECKOUT, install(true)))]),
      []
    );
  });

  /**
   * #240. The rule is a regex over the whole file, so a step someone commented
   * out on the way to replacing it reported the file as anonymous while the
   * live install beside it carried its token.
   */
  it('does not read a commented-out empty token as anonymous access', () => {
    const path = write(
      workflow(CHECKOUT, install(true), [
        '#      - name: Old install',
        '#        env:',
        "#          NODE_AUTH_TOKEN: ''",
        '#        run: npm ci',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path]), []);
  });

  /**
   * The other direction, and the reason the strip is a fix rather than a
   * loosening: commenting out the *value* leaves the key bare, which is the
   * `$` branch of the same rule. Before #239 the value was still read.
   */
  it('reads a token whose value is now a comment as anonymous access', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        env:',
        '          NODE_AUTH_TOKEN: # ${{ secrets.PACKAGE_TOKEN }}',
        '        run: npm ci',
      ])
    );

    assert.ok(
      checkWorkflowAuth([path]).includes(
        `${path} still permits anonymous registry access`
      ),
      checkWorkflowAuth([path]).join('\n')
    );
  });

  /**
   * A `run:` block that answers a git credential prompt is spending a token,
   * and it names that token itself. The rule is that the secret reaches the
   * step, not that it arrives under one name.
   */
  it('rejects an askpass helper the step was never given a secret for', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Validate mergeability into required branches',
        '        run: |',
        '          GIT_ASKPASS="$askpass" git fetch origin develop',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'answers a git credential prompt',
    ]);
  });

  it('accepts an askpass helper handed the secret under its own name', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Validate mergeability into required branches',
        '        env:',
        '          REPO_TOKEN: ${{ secrets.PUSH_TOKEN }}',
        '        run: |',
        '          GIT_ASKPASS="$askpass" git fetch origin develop',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path]), []);
  });

  it('keeps a live push token in a shell block', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Push the release commit',
        '        run: |',
        '          git push https://oauth2:${{ secrets.PUSH_TOKEN }}@git.example.test/kognabo/font.git HEAD',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path]), []);
  });

  /**
   * #249. A token named only in a shell comment is not spent, so the step is
   * unauthenticated whatever the comment says.
   *
   * Moved here from `describe('joinContinuations')`, which it never exercised.
   */
  it('does not accept a package token written only as a shell comment', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        run: |',
        '          npm ci  # NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'reaches the Forgejo package registry without PACKAGE_TOKEN',
    ]);
  });

  /**
   * The block-scalar strip has to read its contents as shell, not as YAML.
   *
   * `withoutTrailingComment` opens a quoted scalar only at the start of a value,
   * which is YAML's rule and correct there. Shell opens a string wherever a
   * quote appears, so under the YAML rule - or under a plain
   * `/(^|[ \t])#.*$/` - the `#` inside `"build #1"` reads as a comment and the
   * live credential twelve characters to its right is deleted with it. The step
   * then reports as needing the token it is holding.
   *
   * This is the row that separates a shell-aware walker from a regex: the two
   * fragment cases below both survive a regex, because the regex carries the
   * same start-or-whitespace guard. Only a quote opening mid-line tells them
   * apart.
   */
  it('keeps a push token to the right of a # inside a shell string', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Push the release commit',
        '        run: |',
        '          echo "build #1" && git push https://oauth2:${{ secrets.PUSH_TOKEN }}@git.example.test/kognabo/font.git HEAD',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path]), []);
  });

  /**
   * The #239 rule, held inside a block scalar this time: a `#` opens a comment
   * only at the start of a line or after whitespace.
   *
   * The fragment is deliberately *unquoted*. Written as `"https://…/x#frag"` it
   * is held by the quote rule above and says nothing about this one - which is
   * the correction to my own review on this PR, where I named the quoted
   * spelling as the guard's canary. It is not; it passes with the guard gone.
   */
  it('keeps a push token to the right of an unquoted url fragment', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Push the release commit',
        '        run: |',
        '          curl -sS https://example.test/x#frag && git push https://oauth2:${{ secrets.PUSH_TOKEN }}@git.example.test/kognabo/font.git HEAD',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path]), []);
  });

  /**
   * The strip has not gone soft: a step that genuinely holds no token is still
   * reported, `#` in a string or not.
   */
  it('still reports an install whose only # is inside a shell string', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        run: |',
        '          echo "release #1: NODE_AUTH_TOKEN not set" ; npm ci',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'reaches the Forgejo package registry without PACKAGE_TOKEN',
    ]);
  });

  /**
   * A backslash escapes the next character, so an escaped quote does not open a
   * string.
   *
   * Without that clause the walker reads `\\"` as opening a quoted string that
   * never closes, and every `#` to its right is treated as being inside it - so
   * the comment below survives the strip and the token it names reads as spent.
   * The failure is silent and points the wrong way: a step holding no
   * credential passes.
   */
  it('does not let an escaped quote hide a comment from the strip', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        run: |',
        '          echo \\" ; npm ci  # NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'reaches the Forgejo package registry without PACKAGE_TOKEN',
    ]);
  });

  /**
   * This branch and #259 both changed the one line that tests a step for its
   * credential, and the merge conflicted on exactly that line. Resolving it in
   * either side's favour compiles and leaves the suite green, so these two rows
   * are what make the wrong resolution fail:
   *
   * - taking this branch's `.includes(requirement.literal)` reverts #259, and
   *   both quoted spellings below report a token the step is holding;
   * - taking develop's `pattern.test(step.body)` reverts #249, and the comment
   *   rows above stop reporting.
   *
   * Kept together in one test because neither half is safe alone.
   */
  it('reads a quoted secret as present through the shell-comment strip', () => {
    for (const quote of ['"', "'"]) {
      const path = write(
        workflow(CHECKOUT, [
          '      - name: Install dependencies',
          '        env:',
          `          NODE_AUTH_TOKEN: ${quote}\${{ secrets.PACKAGE_TOKEN }}${quote}`,
          '        run: |',
          '          npm ci',
        ])
      );

      assert.deepEqual(checkWorkflowAuth([path]), [], `quoted with ${quote}`);
    }
  });

  it('rejects an authenticated remote URL built from a token nothing supplies', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Push version commit',
        '        run: |',
        '          git remote set-url origin "https://oauth2:${PUSH_TOKEN}@git.lewismoten.com/kognabo/font.git"',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'answers a git credential prompt',
    ]);
  });

  it('rejects an npm auth config written from a token nothing supplies', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Write npm auth config',
        '        run: |',
        '          echo "//git.lewismoten.com/api/packages/kognabo/npm/:_authToken=${PACKAGE_TOKEN}" > ~/.npmrc',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), ['writes an npm auth config']);
  });

  it('rejects a workflow that no longer has anything to check', () => {
    const path = write(
      workflow(['      - name: Say hello', '        run: echo hello'])
    );

    assertProblems(checkWorkflowAuth([path]), ['drop it from WORKFLOWS']);
  });

  it('keys the requirement off what a step does, not what it is called', () => {
    assert.ok(requirementsFor('run: npm ci')[0].literal.includes('NODE_AUTH_TOKEN'));
    assert.ok(
      requirementsFor('uses: actions/checkout@v4')[0].literal.includes(
        'PUSH_TOKEN'
      )
    );
    assert.deepEqual(requirementsFor('run: npm run build'), []);
    assert.deepEqual(
      requirementsFor('run: npm version 1.2.3 --no-git-tag-version'),
      []
    );
  });

  /**
   * The shorthand counts.
   *
   * `npm i` resolves `@kognabo/*` through the same registry as `npm ci` and
   * 401s the same way without a token, so a rule that only knows the long
   * spelling is walked past by someone shortening an install step - and the
   * step is then neither checked nor counted, which is the same silence as no
   * rule at all.
   */
  it('gates every spelling of an install, not only the canonical ones', () => {
    for (const command of [
      'npm i',
      'npm in',
      'npm ins',
      'npm inst',
      'npm instal',
      'npm install',
      'npm isnt',
      'npm add',
      'npm ci',
      'npm ic',
      'npm clean-install',
      'npm install-clean',
    ]) {
      assert.deepEqual(
        requirementsFor(`run: ${command}`).map(
          (requirement) => requirement.literal
        ),
        ['NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}'],
        `${command} should need a registry token`
      );
    }
  });

  it('gates registry maintenance commands and flexible whitespace', () => {
    for (const command of [
      'npm update',
      'npm dedupe',
      'npm outdated',
      'npm  ci',
      'npm\tview "@kognabo/font" version',
    ]) {
      assert.deepEqual(
        requirementsFor(`run: ${command}`).map(
          (requirement) => requirement.literal
        ),
        ['NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}'],
        `${command} should need a registry token`
      );
    }
  });

  /**
   * The continued `npm view` in the real `publish.yml`.
   *
   * Named here rather than left to the step count at the bottom of this file,
   * because a count cannot say why a step is gated. `version_is_published`
   * runs
   *
   *     versions="$(npm view "${PACKAGE_NAME}" versions --json \
   *       --registry "${REGISTRY_URL}" --prefer-online 2>/dev/null || true)"
   *
   * and the reach across that backslash is what a whitespace change can
   * quietly narrow. The command's own two words sit on one line and always
   * have, so it is gated by the ordinary rule - the point here is that it
   * stays gated with the continuation present, and the shape is asserted so
   * the test cannot pass by checking a step that stopped being continued.
   */
  it('gates the continued npm view in the real publish.yml', () => {
    const text = readFileSync('.forgejo/workflows/publish.yml', 'utf8');
    const step = steps(text).find((candidate) =>
      candidate.body.includes('version_is_published')
    );

    assert.ok(step, 'publish.yml no longer has a version_is_published step');

    /*
     * The two lines of the continued command, on their own.
     *
     * The step around them also runs `npm publish`, which gates it whatever
     * happens to the `view`, so asserting on the whole step would pass with
     * this command un-gated entirely. Sliced to the command itself so the
     * assertion is about the command it names.
     */
    const lines = step.body.split('\n');
    const start = lines.findIndex((line) => /npm view .*--json \\$/.test(line));

    assert.notEqual(start, -1, 'the npm view in publish.yml is no longer continued across lines');
    assert.deepEqual(
      requirementsFor(lines.slice(start, start + 2).join('\n')).map(
        (requirement) => requirement.literal
      ),
      ['NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}']
    );
  });

  /**
   * A backslash makes two lines one command, and the gate reads it as one.
   *
   * This is the form the whitespace reach was meant to cover and never did:
   * `\s+` cannot match the backslash sitting between `npm` and the line break.
   * So this is not a regression guard but the case closing - without it a step
   * can install its dependencies unauthenticated by wrapping the line.
   */
  it('gates a command continued with a trailing backslash', () => {
    for (const command of [
      'npm \\\n          ci',
      'npm \\\n\t  install',
      'npm \\\r\n          publish',
    ]) {
      assert.deepEqual(
        requirementsFor(`run: |\n          ${command}`).map(
          (requirement) => requirement.literal
        ),
        ['NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}'],
        `${JSON.stringify(command)} should need a registry token`
      );
    }
  });

  /**
   * Two lines that merely follow each other are two commands.
   *
   * Nothing in the tree writes these, and a bare `npm` is not valid shell - but
   * a matcher that crosses a newline reports a step as needing a token it never
   * spends, and a rule that cries wolf is how a gate gets ignored. This pair is
   * the only thing holding the matcher to one line, which is also what makes
   * the backslash test above mean anything.
   */
  it('does not read two lines as one command', () => {
    for (const body of [
      'run: |\n          npm\n          update',
      'run: |\n          echo npm\n          ci',
      'run: |\n          npm run build\n          view-report',
    ]) {
      assert.deepEqual(
        requirementsFor(body),
        [],
        `${JSON.stringify(body)} should need nothing`
      );
    }
  });

  /**
   * Nothing that merely starts with an install alias.
   *
   * The alternation is anchored on both sides, so `npm install` inside a
   * longer word and `npm information` are not installs - and neither is a
   * script whose *name* happens to start with one.
   */
  it('does not read a longer word as an install', () => {
    for (const command of [
      'npm run install-fonts',
      'npm inspect',
      'npm information',
      'npm adduser',
    ]) {
      assert.deepEqual(
        requirementsFor(`run: ${command}`),
        [],
        `${command} should need nothing`
      );
    }
  });

  /**
   * The word has to be the client, not the tail of another one.
   *
   * `npm` reached through a path is still npm and is gated. The other known
   * clients are gated too because they read the same `.npmrc`; unrelated
   * commands remain outside the rule. Pinned in both directions because the
   * word boundary is the only thing holding them apart, and without a test
   * either edge can be deleted with the suite still green.
   *
   * `yarn up` and `npm upgrade` are here for that last reason specifically
   * (#295). They are the two entries `PACKAGE_CLIENT_SUBCOMMANDS` adds beyond
   * `REGISTRY_SUBCOMMANDS` that nothing else reaches - dropping either, or
   * both, left all 129 tests passing, while dropping its neighbour `'info'`
   * failed one. `npm up` is the documented short alias for `npm update`, which
   * `REGISTRY_SUBCOMMANDS` already carries, so without a row the gate reads the
   * long spelling and walks past the short one.
   */
  it('gates known package clients and not unrelated commands', () => {
    assert.deepEqual(
      requirementsFor('run: ./node_modules/.bin/npm ci').map(
        (requirement) => requirement.literal
      ),
      ['NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}']
    );
    for (const command of [
      'pnpm install',
      'pnpm add @kognabo/font',
      'yarn',
      'yarn install',
      'yarn add @kognabo/font',
      'yarn info @kognabo/font',
      'yarn up @kognabo/font',
      'npm upgrade',
      'yarnpkg',
      'yarnpkg --frozen-lockfile',
      'bun install',
    ]) {
      assert.deepEqual(
        requirementsFor(`run: ${command}`).map(
          (requirement) => requirement.literal
        ),
        ['NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}'],
        `${command} should need the package token`
      );
    }
    for (const command of [
      'npm run build',
      'pnpm run build',
      'yarn run build',
      'yarnpkg run build',
      'bun run build',
    ]) {
      assert.deepEqual(requirementsFor(`run: ${command}`), []);
    }
  });

  it('reports an install-shaped command from an unrecognised package client', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        run: moonpm install',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'uses unrecognised package client moonpm',
    ]);
    assert.deepEqual(
      requirementsFor('run: moonpm install').map((requirement) => requirement.literal),
      ['a supported package-client rule']
    );
    assert.deepEqual(requirementsFor('run: apt-get install tesseract'), []);
    assert.deepEqual(requirementsFor('run: pip3 install fonttools'), []);
    for (const command of [
      'git add package.json package-lock.json',
      'docker publish font',
      'echo update',
      'apk add --no-cache git',
      'cargo add serde',
    ]) {
      assert.deepEqual(requirementsFor(`run: ${command}`), [], `${command} is not a client detector`);
    }
  });

  /**
   * The six survivors of #302's narrowing were all `composer` in
   * `internet-radio`'s `ci.yml`, plus `brew` in the same class. They cannot
   * spend this repo's `.npmrc` credentials, so they belong beside `apt`/`pip`
   * rather than in the report (#303).
   *
   * `install` is asserted per client rather than for one representative:
   * `NON_NPM_PACKAGE_CLIENTS` is an alternation inside a lookahead, and a
   * missing `\b` or a bad ordering exempts some entries and not others.
   */
  it('exempts package clients that cannot spend this repo credentials', () => {
    for (const client of [
      'apt',
      'apt-get',
      'apk',
      'dnf',
      'yum',
      'pip',
      'pip3',
      'composer',
      'brew',
      'cargo',
    ]) {
      assert.deepEqual(
        requirementsFor(`run: ${client} install jq`),
        [],
        `${client} install cannot spend this repo's registry credentials`
      );
    }

    // The exemption is a whole-word list, not a prefix one: a client whose
    // name merely starts with an exempt one is still unrecognised.
    assert.deepEqual(
      requirementsFor('run: composerly install').map((r) => r.client),
      ['composerly']
    );
    assert.deepEqual(
      requirementsFor('run: brewpm install').map((r) => r.client),
      ['brewpm']
    );
  });

  /**
   * `exec()?.[1]` returned the first unknown client in a step and went quiet
   * about the rest, so a second one stayed hidden until the first was fixed
   * (#303). The regex now carries `g`, which is stateful under `exec` - these
   * cases run `requirementsFor` repeatedly to pin that `lastIndex` does not
   * carry between calls.
   */
  it('reports every unrecognised client in a step, not just the first', () => {
    const body = ['run: |', '  moonpm install', '  starpm ci'].join('\n');

    assert.deepEqual(
      requirementsFor(body).map((requirement) => requirement.client),
      ['moonpm', 'starpm']
    );

    // Same step read twice: a shared `lastIndex` would drop the first match.
    assert.deepEqual(
      requirementsFor(body).map((requirement) => requirement.client),
      ['moonpm', 'starpm']
    );

    // The same client twice is one problem, not two.
    assert.deepEqual(
      requirementsFor(['run: |', '  moonpm install', '  moonpm ci'].join('\n')).map(
        (requirement) => requirement.client
      ),
      ['moonpm']
    );

    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        run: |',
        '          moonpm install',
        '          starpm ci',
      ])
    );
    assertProblems(checkWorkflowAuth([path]), [
      'uses unrecognised package client moonpm',
      'uses unrecognised package client starpm',
    ]);
  });

  /**
   * Every other requirement is cleared by the step carrying its `literal`.
   * This one is pushed unconditionally, so the message must not read as a
   * workflow-shaped instruction - it names the file that can actually fix it
   * (#303).
   */
  it('points the unrecognised-client problem at the script that can fix it', () => {
    const [requirement] = requirementsFor('run: moonpm install');
    const message = requirement.problem(requirement.client);

    assert.match(message, /scripts\/check-forgejo-workflow-auth\.mjs/);
    assert.match(message, /NON_NPM_PACKAGE_CLIENTS/);
    assert.match(message, /no edit to this step clears this/);
  });

  /**
   * The same commands, read out of workflow text rather than a bare string.
   *
   * `requirementsFor('run: yarn')` is a literal with no trailing newline, which
   * is the one shape `steps()` never yields: every step in a real file ends its
   * body with a line break, or has a sibling written below it. The bare-`yarn`
   * arm was anchored to the end of the *text*, so it matched that literal and
   * nothing a file can contain - the suite was green and the gate fired on no
   * real workflow. These cases go through `steps()` on whole workflow text, in
   * both step positions, so the anchor is pinned to what the runtime hands it.
   */
  it('gates bare yarn and bun subcommands read out of workflow text', () => {
    const cases = [
      ['yarn', true],
      ['bun i', true],
      ['bun add left-pad', true],
      ['bun install', true],
      ['yarn run build', false],
    ];

    for (const [command, gated] of cases) {
      for (const [position, body] of [
        ['only step', [`      - name: Install`, `        run: ${command}`]],
        [
          'step above another',
          [
            `      - name: Install`,
            `        run: ${command}`,
            '      - name: Build',
            '        run: npm run build',
          ],
        ],
        [
          'last line of a block scalar',
          [`      - name: Install`, '        run: |', `          ${command}`],
        ],
      ]) {
        const [step] = steps(workflow(body).join('\n'));
        const literals = requirementsFor(step.body).map(
          (requirement) => requirement.literal
        );

        assert.deepEqual(
          literals,
          gated ? ['NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}'] : [],
          `${command} (${position}) should ${gated ? 'need' : 'not need'} the package token`
        );
      }
    }
  });

  /**
   * `npm publish` on its own.
   *
   * `publish.yml`'s Publish step also runs `npm view` inside its
   * already-published check, so a test built on the real step passes with the
   * `publish` arm deleted - the `view` arm covers it. A step that only
   * publishes is the ordinary shape, and it is the one that pins this arm.
   */
  it('gates a step that only publishes', () => {
    const path = write(
      workflow([
        '      - name: Publish',
        '        run: npm publish --provenance false',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), ['Forgejo package registry']);
  });

  it('splits a job into one entry per step', () => {
    const found = steps(workflow(CHECKOUT, install(true)).join('\n'));

    assert.equal(found.length, 2);
    assert.ok(found[0].body.includes('actions/checkout@v4'));
    assert.ok(found[1].body.includes('npm ci'));
  });

  /**
   * A step reaches down, never sideways.
   *
   * Bounding a body by the next `- name:` alone makes the last step of a job
   * run on through everything up to the next job's first step - including that
   * job's job-level `env:`. The `includes(literal)` test then passes on a
   * token that is not in scope for the step at all, and `deploy.yml`'s
   * `push_showcase:` job carries exactly that shape of job-level `env:` block.
   */
  it('does not let a job-level env: authenticate the previous job', () => {
    const path = write([
      'jobs:',
      '  first:',
      '    steps:',
      ...CHECKOUT,
      '      - name: Install dependencies',
      '        run: npm ci',
      '  second:',
      '    env:',
      '      NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
      '    steps:',
      ...CHECKOUT,
    ]);

    assertProblems(checkWorkflowAuth([path]), [
      'reaches the Forgejo package registry without PACKAGE_TOKEN',
    ]);
  });

  it('ends the last step of a job at the job, not at the next step', () => {
    const found = steps(
      [
        'jobs:',
        '  first:',
        '    steps:',
        '      - name: Install dependencies',
        '        run: npm ci',
        '  second:',
        '    env:',
        '      NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '    steps:',
        ...CHECKOUT,
      ].join('\n')
    );

    assert.equal(found.length, 2);
    assert.ok(found[0].body.includes('npm ci'));
    assert.ok(!found[0].body.includes('NODE_AUTH_TOKEN'));
    assert.ok(!found[0].body.includes('second:'));
  });

  /**
   * A sibling list item at the step's own indent is the next step, whether or
   * not the start matcher recognises what it leads with - a step may lead with
   * `- id:` or `- if:` just as legally as with `- name:`. The boundary is the
   * indent itself, not the set of starts we happened to match. Asserted on a
   * lead-key the matcher does not know, so the two rules stay independent:
   * were the boundary to fall back on the start list, the unrecognised item
   * would be swallowed and its `npm publish` would read as this step's.
   */
  it('stops at a sibling list item it does not recognise as a step', () => {
    const found = steps(
      [
        'jobs:',
        '  first:',
        '    steps:',
        '      - name: Install dependencies',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: npm ci',
        '      - id: release',
        '        run: npm publish',
      ].join('\n')
    );

    assert.equal(found.length, 2);
    assert.ok(found[0].body.includes('npm ci'));
    assert.ok(found[1].body.includes('npm publish'));
  });

  /**
   * The `- run:` shorthand is a whole step, and the failure it hides is
   * silence rather than a wrong answer: unseen by `steps`, it is never handed
   * to `requirementsFor`, so an unauthenticated `npm ci` draws no complaint
   * and does not even appear in the count the gate prints.
   */
  it('checks a step written as the `- run:` shorthand', () => {
    const lines = workflow(CHECKOUT, ['      - run: npm ci']);
    const found = steps(lines.join('\n'));

    assert.equal(found.length, 2);
    assert.ok(found[1].body.includes('npm ci'));
    assertProblems(checkWorkflowAuth([write(lines)]), [
      'reaches the Forgejo package registry without PACKAGE_TOKEN',
    ]);
  });

  it('accepts a `- run:` shorthand step that carries its own token', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - run: npm ci',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path]), []);
  });

  /**
   * A named step's own `run:` sits past list-item position, so widening the
   * start matcher must not split one step into two - which would give the
   * second half the `run:` and leave the `env:` above it with the first,
   * reporting a token the step plainly carries as missing.
   */
  it("does not read a named step's run: line as a second step", () => {
    const found = steps(workflow(CHECKOUT, install(true)).join('\n'));

    assert.equal(found.length, 2);
    assert.ok(found[1].body.includes('npm ci'));
    assert.ok(found[1].body.includes('NODE_AUTH_TOKEN'));
  });

  /**
   * Nested data is not a workflow step. The old indentation matcher mistook
   * this `run:` value for a second step; parsing the `jobs.*.steps` sequence
   * keeps it out of the authentication scan.
   */
  it('does not read a nested run value as a workflow step', () => {
    const found = steps(
      [
        'jobs:',
        '  build:',
        '    steps:',
        '      - name: Outer',
        '        with:',
        '          entries:',
        '            - name: nested',
        '              run: npm ci',
      ].join('\n')
    );

    assert.equal(found.length, 1);
    assert.ok(!found[0].body.includes('npm ci'));
  });

  it('keeps a step-level env: that sits below the run: line', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        run: npm ci',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path]), []);
  });

  /**
   * Neither a paragraph break in a `run: |` block nor a comment somebody left
   * at column zero is structure, so neither ends a step. Asserted on the body
   * rather than on the verdict - a body clipped at the blank line loses the
   * `npm ci` too, which takes the requirement away with it and lets the gate
   * fall silent rather than fail.
   */
  it('reads through the blank lines and comments inside a run: block', () => {
    const lines = workflow(CHECKOUT, [
      '      - name: Install dependencies',
      '        shell: bash',
      '        run: |',
      '          set -euo pipefail',
      '          cat > "$askpass" <<EOF',
      '          #!/usr/bin/env bash',
      '          EOF',
      '',
      '          npm ci',
      '# a comment nobody indented',
      '        env:',
      '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
    ]);
    const found = steps(lines.join('\n'));

    assert.equal(found.length, 2);
    assert.ok(found[1].body.includes('npm ci'));
    assert.ok(found[1].body.includes('NODE_AUTH_TOKEN'));
    assert.deepEqual(checkWorkflowAuth([write(lines)]), []);
  });

  /**
   * One test per rule, because all four are the same `includes` against a
   * literal and a fix to one of them is a fix to none of the others. The
   * commented line in each of these is the line the rule looks for, so before
   * the strip every one of these workflows was reported clean.
   */
  it('does not accept a commented-out NODE_AUTH_TOKEN as the registry credential', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        env:',
        '          # NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: npm ci',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'reaches the Forgejo package registry without PACKAGE_TOKEN',
    ]);
  });

  it('does not accept a commented-out checkout token', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Check out the release branch',
        '        uses: actions/checkout@v4',
        '        with:',
        '          # token: ${{ secrets.PUSH_TOKEN }}',
        '          ref: develop',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'checks out repository content without PUSH_TOKEN',
    ]);
  });

  it('does not accept a commented-out secret as an askpass credential', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Push the release commit',
        '        run: |',
        '          # PUSH_TOKEN: ${{ secrets.PUSH_TOKEN }}',
        '          GIT_ASKPASS="$askpass" git push origin develop',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'answers a git credential prompt',
    ]);
  });

  it('does not accept a commented-out secret beside an npm auth config', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Write the npm auth config',
        '        run: |',
        '          # PACKAGE_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '          echo "//host/api/packages/kognabo/npm/:_authToken=${NODE_AUTH_TOKEN}" >> ~/.npmrc',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'writes an npm auth config for the Forgejo registry',
    ]);
  });

  /**
   * The other direction, and the reason the strip is applied to what a step
   * *needs* and not only to what it carries. This step reaches no registry, so
   * a rule demanding a token of it is a false report against a step that
   * spends nothing. On `develop` this passed too - but by accident, the
   * commented token answering for the commented command - so stripping one
   * side alone would have turned a silent hole into a noisy lie.
   */
  it('asks nothing of a step whose registry command is commented out', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        # env:',
        '        #   NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        # run: npm ci',
        '        run: echo "skipped while the registry is down"',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path]), []);
  });

  /**
   * #239: the same four rules, with the token written as a comment *after* a
   * value rather than as a line of its own. One per rule again - the strip
   * reaches all four from one place now, but they are still four `includes`
   * against four literals, and a test that covered only the registry rule
   * would say nothing about the other three.
   *
   * All four were reported clean on `develop` `96f70ad`.
   */
  it('does not accept a trailing-comment NODE_AUTH_TOKEN as the registry credential', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        run: npm ci  # NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'reaches the Forgejo package registry without PACKAGE_TOKEN',
    ]);
  });

  it('does not accept a trailing-comment checkout token', () => {
    const path = write(
      workflow(
        [
          '      - name: Check out the release branch',
          '        uses: actions/checkout@v4',
          '        with:',
          '          ref: develop  # token: ${{ secrets.PUSH_TOKEN }}',
        ],
        install(true)
      )
    );

    assertProblems(checkWorkflowAuth([path]), [
      'checks out repository content without PUSH_TOKEN',
    ]);
  });

  it('does not accept a trailing-comment secret as an askpass credential', () => {
    const path = write(
      workflow(CHECKOUT, install(true), [
        '      - name: Push the release commit',
        '        env:  # PUSH_TOKEN: ${{ secrets.PUSH_TOKEN }}',
        '          GIT_AUTHOR_NAME: release',
        '        run: |',
        '          GIT_ASKPASS="$askpass" git push origin develop',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'answers a git credential prompt',
    ]);
  });

  it('does not accept a trailing-comment secret beside an npm auth config', () => {
    const path = write(
      workflow(CHECKOUT, install(true), [
        '      - name: Write the npm auth config',
        '        env:  # PACKAGE_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '          HOST: git.example.test',
        '        run: |',
        '          echo "//host/api/packages/kognabo/npm/:_authToken=${NODE_AUTH_TOKEN}" >> ~/.npmrc',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'writes an npm auth config for the Forgejo registry',
    ]);
  });

  /**
   * The direction that costs a real workflow: the strip must not read a `#`
   * that opens no comment, or the gate starts reporting authenticated steps as
   * unauthenticated and gets ignored. The `#` here sits inside a `run: |`
   * block, which is shell and never stripped, and the two on `uses:`/`with:`
   * lines follow a non-space character, which is not a comment to YAML either.
   */
  it('leaves a step whose # opens no comment alone', () => {
    const path = write(
      workflow(
        [
          '      - name: Checkout',
          '        uses: actions/checkout@v4',
          '        with:',
          '          ref: refs/heads/main#1',
          '          token: ${{ secrets.PUSH_TOKEN }}',
        ],
        [
          '      - name: Install dependencies',
          '        env:',
          '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
          '        run: |',
          '          sed -i "s/#comment//" file',
          '          npm ci',
        ]
      )
    );

    assert.deepEqual(checkWorkflowAuth([path]), []);
  });

  /**
   * #259. Quoting an expression is ordinary YAML and, inside a flow mapping,
   * the only legal spelling - so a rule that matched the unquoted string
   * reported a token the step was plainly holding, and the fix it named was to
   * unquote a value that in flow style does not parse unquoted.
   *
   * Both quote characters, on both `key: ${{ secrets.* }}` rules, and with the
   * spacing YAML permits. The registry rule is included because it is a
   * separate literal reached by a separate branch; sharing a helper is not the
   * same as sharing a test.
   */
  it('reads a quoted secret expression as present', () => {
    for (const token of [
      '${{ secrets.PUSH_TOKEN }}',
      '"${{ secrets.PUSH_TOKEN }}"',
      "'${{ secrets.PUSH_TOKEN }}'",
      '  ${{ secrets.PUSH_TOKEN }}',
    ]) {
      const path = write(
        workflow(
          [
            '      - name: Checkout',
            '        uses: actions/checkout@v4',
            '        with:',
            `          token: ${token}`,
          ],
          install(true)
        )
      );

      assert.deepEqual(
        checkWorkflowAuth([path]),
        [],
        `token: ${token} should be read as present`
      );
    }

    for (const secret of [
      '${{ secrets.PACKAGE_TOKEN }}',
      '"${{ secrets.PACKAGE_TOKEN }}"',
      "'${{ secrets.PACKAGE_TOKEN }}'",
    ]) {
      const path = write(
        workflow(CHECKOUT, [
          '      - name: Install dependencies',
          '        env:',
          `          NODE_AUTH_TOKEN: ${secret}`,
          '        run: npm ci',
        ])
      );

      assert.deepEqual(
        checkWorkflowAuth([path]),
        [],
        `NODE_AUTH_TOKEN: ${secret} should be read as present`
      );
    }
  });

  /**
   * The quote is the only thing widened, and these are the edges that say so.
   * Without them the pattern could be loosened to `['"]?...['"]?` or to
   * `[^\S\r\n]*` and stay green - and each of those accepts a step that is
   * not carrying what it claims.
   *
   * `token:${{ ... }}` is in the table because YAML does not read it as a
   * mapping at all, so a gate that calls it satisfied is passing a step whose
   * token is not there. `MY_NODE_AUTH_TOKEN` is the other direction: a longer
   * name that ends in the one being checked.
   */
  it('does not read a half-quoted or misspelt secret as present', () => {
    const invalid = [
      ['          token: "${{ secrets.PUSH_TOKEN }}\'', 'mismatched quotes'],
      ['          token: "${{ secrets.PUSH_TOKEN }}', 'unclosed quote'],
    ];

    for (const [line, why] of invalid) {
      const path = write(
        workflow([
          '      - name: Checkout',
          '        uses: actions/checkout@v4',
          '        with:',
          line,
        ])
      );
      assertProblems(checkWorkflowAuth([path]), ['is not valid YAML'], why);
    }

    const reported = [
      ['          token:${{ secrets.PUSH_TOKEN }}', 'no space after the key'],
      ['          my_token: ${{ secrets.PUSH_TOKEN }}', 'a different key'],
    ];

    for (const [line, why] of reported) {
      const path = write(
        workflow(
          [
            '      - name: Checkout',
            '        uses: actions/checkout@v4',
            '        with:',
            line,
          ],
          install(true)
        )
      );

      assertProblems(
        checkWorkflowAuth([path]),
        ['checks out repository content without PUSH_TOKEN'],
        why
      );
    }

    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        env:',
        '          MY_NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: npm ci',
      ])
    );

    assertProblems(checkWorkflowAuth([path]), [
      'reaches the Forgejo package registry without PACKAGE_TOKEN',
    ]);
  });

  /**
   * The two `run:`-side rules were never affected, and this pins why rather
   * than leaving it to be rediscovered: they look for the bare
   * `${{ secrets.* }}` expression, which is still a substring of itself when
   * something quotes it. #259 named all three; only the two `key: value`
   * literals could break.
   */
  it('was never broken for the rules that match a bare expression', () => {
    const HOST = 'git.lewismoten.com';

    for (const token of [
      '${{ secrets.PUSH_TOKEN }}',
      '"${{ secrets.PUSH_TOKEN }}"',
      "'${{ secrets.PUSH_TOKEN }}'",
    ]) {
      const body = `run: git push https://oauth2:${token}@${HOST}/kognabo/font.git`;

      assert.deepEqual(
        requirementsFor(body).filter(
          (requirement) => !requirement.pattern.test(body)
        ),
        []
      );
    }
  });

  /**
   * A quoted token that is commented out is still absent. The comment strip
   * runs before any of this, so widening the rule to accept a quote did not
   * hand the commented-out form a way back in (#232).
   */
  it('does not read a commented-out quoted token as present', () => {
    const path = write(
      workflow(
        [
          '      - name: Checkout',
          '        uses: actions/checkout@v4',
          '        with:',
          '          # token: "${{ secrets.PUSH_TOKEN }}"',
          '          ref: main',
        ],
        install(true)
      )
    );

    assertProblems(checkWorkflowAuth([path]), [
      'checks out repository content without PUSH_TOKEN',
    ]);
  });
});

describe('containerCredentials', () => {
  it('reads an inline job-level container image', () => {
    assert.deepEqual(
      containerCredentials([
        'jobs:',
        '  build:',
        '    container: example.test/image:latest',
      ].join('\n')),
      [{
        line: 2,
        image: 'example.test/image:latest',
        username: undefined,
        password: undefined,
      }]
    );
  });

  it('reads credentials from the job-level container', () => {
    assert.deepEqual(
      containerCredentials([
        'jobs:',
        '  build:',
        '    container:',
        '      image: example.test/image:latest',
        '      credentials:',
        '        username: ${{ github.actor }}',
        '        password: ${{ secrets.PACKAGE_TOKEN }}',
      ].join('\n')),
      [{
        line: 2,
        image: 'example.test/image:latest',
        username: '${{ github.actor }}',
        password: '${{ secrets.PACKAGE_TOKEN }}',
      }]
    );
  });

  it('reports nothing for a job that declares no container', () => {
    assert.deepEqual(
      containerCredentials(['jobs:', '  build:', '    runs-on: ubuntu-latest'].join('\n')),
      []
    );
  });

  /**
   * The four cases below all used to return `[]`, which is the same answer as
   * the test above - a file with no containers in it. #369: a walk that cannot
   * read the tree has to be distinguishable from a walk that read it and found
   * nothing, or the gate's silence means two different things.
   */
  it('marks a file it cannot parse as unreadable rather than containerless', () => {
    const [only] = containerCredentials(['jobs:', '  build:', '   bad: ['].join('\n'));

    assert.equal(only.line, null);
    assert.ok(only.unreadable, `expected an unreadable reason, got ${JSON.stringify(only)}`);
  });

  it('marks duplicate job keys as unreadable', () => {
    const [only] = containerCredentials(
      ['jobs:', '  build:', '    container: a.test/i:1', '  build:', '    container: b.test/i:1'].join('\n')
    );

    assert.ok(only.unreadable, `expected an unreadable reason, got ${JSON.stringify(only)}`);
  });

  it('marks a jobs: that is not a mapping as unreadable', () => {
    assert.deepEqual(
      containerCredentials(['jobs: build'].join('\n')),
      [{ line: null, unreadable: 'jobs: is not a mapping of jobs' }]
    );
  });

  it('marks a job whose body is not a mapping as unreadable', () => {
    assert.deepEqual(
      containerCredentials(['jobs:', '  build: ubuntu-latest'].join('\n')),
      [{ line: 2, unreadable: 'the job body is not a mapping' }]
    );
  });

  it('marks a container that is neither an image string nor a mapping as unreadable', () => {
    assert.deepEqual(
      containerCredentials(
        ['jobs:', '  build:', '    container:', '      - image: a.test/i:1'].join('\n')
      ),
      [{ line: 2, unreadable: 'container: is neither an image string nor a mapping' }]
    );
  });
});

describe('summary', () => {
  /**
   * The count, not the exit code. A gate that walks nothing exits 0 too, so
   * the number in the sentence is the only thing that separates the two.
   */
  it('counts every job container the walk reached', () => {
    const path = write([
      'jobs:',
      '  build:',
      '    container:',
      '      image: git.lewismoten.com/kognabo/runner-image:php-8.5-node-26',
      '      credentials:',
      '        username: ${{ github.actor }}',
      '        password: ${{ secrets.PACKAGE_TOKEN }}',
      '    steps:',
      ...CHECKOUT,
      ...install(true),
      '  publish:',
      '    container: git.lewismoten.com/kognabo/runner-image:php-8.5-node-26',
      '    steps:',
      ...CHECKOUT,
    ]);

    assert.deepEqual(summary([path], readFileSync), [
      'Forgejo workflow authentication: 3 checkout and registry step(s) across 1 workflows carry their own token.',
      'Forgejo workflow containers: 2 of 2 job container(s) across 1 workflows carry an expression username and PACKAGE_TOKEN.',
    ]);
  });

  it('says zero when no job declares a container', () => {
    const path = write(workflow(CHECKOUT, install(true)));

    assert.equal(
      summary([path], readFileSync)[1],
      'Forgejo workflow containers: 0 of 0 job container(s) across 1 workflows carry an expression username and PACKAGE_TOKEN.'
    );
  });
});

describe('withoutComments', () => {
  it('blanks a comment line whatever it is indented to', () => {
    assert.equal(
      withoutComments(['  live', '# flush', '        # indented', '  also'].join('\n')),
      ['  live', '', '', '  also'].join('\n')
    );
  });

  /**
   * Blanked, not dropped. Removing the lines would let `run: npm` and a `ci`
   * on the far side of a comment read as one command that nobody wrote.
   */
  it('keeps the line count so a step\'s lines cannot be joined', () => {
    const text = ['a', '# b', 'c'].join('\n');

    assert.equal(withoutComments(text).split('\n').length, text.split('\n').length);
  });

  /**
   * The two forms #239 named as the reason the whole-line strip stopped where
   * it did. Neither `#` follows whitespace, so neither opens a comment, and
   * telling them apart costs no YAML reader.
   */
  it('leaves a # that opens no comment alone', () => {
    for (const line of [
      '        run: sed -i "s/#comment//" file',
      '        run: curl "https://example.test/x#frag"',
      '          BRANCH: refs/heads/main#1',
    ]) {
      assert.equal(withoutComments(line), line);
    }
  });

  /**
   * A quoted scalar keeps its ` #`, because YAML does not read inside quotes -
   * and only where the value *opens* with the quote, which is what YAML means
   * by quoted. A quote partway through a plain scalar is an ordinary
   * character and protects nothing after it.
   */
  it('leaves a # inside a quoted value alone', () => {
    for (const line of [
      '          MESSAGE: "release # 3"',
      "          MESSAGE: 'release # 3'",
      '          MESSAGE: "it said \\"go # now\\""',
      "          MESSAGE: 'it''s # fine'",
    ]) {
      assert.equal(withoutComments(line), line);
    }

    assert.equal(
      withoutComments('        run: echo "hello # world"'),
      '        run: echo "hello'
    );
  });

  /**
   * #239: the same defect as the whole-line case, one line narrower. The
   * literal is what every rule below matches on, so a commented one answers
   * for a live one wherever it sits on the line.
   */
  it('takes a comment off the end of a line', () => {
    assert.equal(
      withoutComments(
        '        run: npm ci  # NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}'
      ),
      '        run: npm ci'
    );
  });

  /**
   * Inside a `run: |` block the text is shell, not YAML. A `#` there is
   * whatever the shell says it is, and a heredoc may carry one that is nobody's
   * comment at all - so the block is left as written, and the stripping resumes
   * at the sibling key that ends it.
   */
  it('leaves a block scalar to the shell and resumes at the key that ends it', () => {
    const body = [
      '      - name: Write npmrc',
      '        run: |',
      "          cat > ~/.npmrc <<'EOF'",
      '          # registry auth  # not a comment to this file',
      '          //git.example.test/api/packages/kognabo/npm/:_authToken=${NODE_AUTH_TOKEN}',
      '          EOF',
      '        env:  # still YAML',
      '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
    ];

    assert.deepEqual(withoutComments(body.join('\n')).split('\n'), [
      ...body.slice(0, 3),
      '',
      ...body.slice(4, 6),
      '        env:',
      body[7],
    ]);
  });

  /**
   * A paragraph break does not end a block scalar, so the shell on the far
   * side of one is still shell. A blank line carries no indentation to compare
   * against, and reading it as an outdent would drop the rest of the block
   * back into YAML mid-heredoc.
   */
  it('reads through a paragraph break inside a block scalar', () => {
    const body = [
      '        run: |',
      '          set -eu',
      '',
      '          sed -i "s/x/y/" file  # kept: this line is shell',
    ];

    assert.equal(withoutComments(body.join('\n')), body.join('\n'));
  });

  /**
   * `run: | # install` is legal YAML, and a header this misses would hand the
   * shell below it to the stripper as if it were YAML.
   */
  it('reads a block header that carries its own comment', () => {
    assert.deepEqual(
      withoutComments(
        ['        run: | # install', '          npm ci  # keep me'].join('\n')
      ).split('\n'),
      ['        run: |', '          npm ci  # keep me']
    );
  });
});

describe('joinContinuations', () => {
  it('joins a line continued with a trailing backslash', () => {
    assert.equal(joinContinuations('npm \\\n  ci'), 'npm ci');
    assert.equal(joinContinuations('npm \\\r\n\t ci'), 'npm ci');
  });

  it('leaves lines that are not continued alone', () => {
    assert.equal(joinContinuations('npm\n  update'), 'npm\n  update');
  });

  /**
   * A backslash mid-line escapes the next character; it does not continue the
   * line. Only one at the end of a line does, and the difference is the `\n`
   * in the pattern.
   */
  it('does not join on a backslash away from the end of a line', () => {
    assert.equal(
      joinContinuations('printf a\\tb\n  npm ci'),
      'printf a\\tb\n  npm ci'
    );
  });});

describe('isDirectRun', () => {
  it('is true when node was pointed at this script', () => {
    assert.equal(
      isDirectRun(['node', '/repo/scripts/check-forgejo-workflow-auth.mjs']),
      true
    );
  });

  it('is false when the module was loaded by the test runner', () => {
    assert.equal(
      isDirectRun([
        'node',
        '/repo/scripts/check-forgejo-workflow-auth.test.mjs',
      ]),
      false
    );
  });
});

/**
 * Every rule in this gate is applied per workflow, to a list written by hand.
 * That list is the one part nothing else checks.
 */
describe('unlistedWorkflows', () => {
  const LISTED = [
    '.forgejo/workflows/build.yml',
    '.forgejo/workflows/deploy.yml',
    '.forgejo/workflows/publish.yml',
  ];

  it('is empty when the list names every workflow on disk', () => {
    assert.deepEqual(
      unlistedWorkflows(LISTED, '.forgejo/workflows', () => [
        'build.yml',
        'deploy.yml',
        'publish.yml',
      ]),
      []
    );
  });

  it('names a workflow the list leaves out', () => {
    assert.deepEqual(
      unlistedWorkflows(LISTED, '.forgejo/workflows', () => [
        'build.yml',
        'deploy.yml',
        'publish.yml',
        'release.yml',
      ]),
      ['.forgejo/workflows/release.yml']
    );
  });

  it('reads .yaml as a workflow too', () => {
    assert.deepEqual(
      unlistedWorkflows(LISTED, '.forgejo/workflows', () => ['release.yaml']),
      ['.forgejo/workflows/release.yaml']
    );
  });

  /**
   * Reporting a stray `README.md` as an unchecked workflow would train people
   * to ignore this rule, which costs more than the rule is worth.
   */
  it('ignores a file that is not a workflow', () => {
    assert.deepEqual(
      unlistedWorkflows(LISTED, '.forgejo/workflows', () => [
        'build.yml',
        'deploy.yml',
        'publish.yml',
        'README.md',
      ]),
      []
    );
  });

  it('fails the gate rather than only reporting the list', () => {
    const path = write(workflow(CHECKOUT, install(true)));
    const problems = checkWorkflowAuth(
      [path],
      readIdentity(),
      '.npmrc',
      '.forgejo/workflows'
    );

    assertProblems(problems, [
      '.forgejo/workflows/build.yml is not in WORKFLOWS',
      '.forgejo/workflows/deploy.yml is not in WORKFLOWS',
      '.forgejo/workflows/publish.yml is not in WORKFLOWS',
    ]);
  });

  it('names every workflow file that is on disk', () => {
    assert.deepEqual(unlistedWorkflows([]), [
      '.forgejo/workflows/build.yml',
      '.forgejo/workflows/deploy.yml',
      '.forgejo/workflows/publish.yml',
    ]);
  });
});

describe('credentialTargets', () => {
  const identity = {
    package: '@kognabo/font',
    repository: 'git.lewismoten.com/kognabo/font',
  };

  /**
   * A token that is present, valid and aimed at the wrong repository does not
   * fail - it succeeds somewhere else. `tile-support`'s `main` still spends
   * every token on `plugin-event-channel`, the repo its workflows were copied
   * from, and every rule above passes that file without complaint.
   */
  it('names a git remote pointed at another repository', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Push version commit',
        '        env:',
        '          PUSH_TOKEN: ${{ secrets.PUSH_TOKEN }}',
        '        run: |',
        '          git remote set-url origin "https://oauth2:${PUSH_TOKEN}@git.lewismoten.com/kognabo/tile-support.git"',
      ])
    );

    assertProblems(checkWorkflowAuth([path], identity), [
      'spends its credential on repository git.lewismoten.com/kognabo/tile-support',
    ]);
  });

  it('accepts a git remote pointed at this repository', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Push version commit',
        '        env:',
        '          PUSH_TOKEN: ${{ secrets.PUSH_TOKEN }}',
        '        run: |',
        '          git remote set-url origin "https://oauth2:${PUSH_TOKEN}@git.lewismoten.com/kognabo/font.git"',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  it('keeps target positions accurate after a long literal scalar', () => {
    const body = [
      '        run: |',
      ...Array.from({ length: 60 }, (_, index) => `          echo line ${index}`),
      '          git remote set-url origin "https://oauth2:$TOKEN@git.lewismoten.com/kognabo/tile-support.git"',
    ].join('\n');
    const target = credentialTargets(body)[0];
    const targetLine = 62;

    assert.equal(target.value, 'git.lewismoten.com/kognabo/tile-support');
    assert.equal(body.slice(0, target.index).split('\n').length, targetLine);
  });

  it('keeps target positions accurate after shell continuations', () => {
    const continuations = Array.from(
      { length: 3 },
      (_, index) => `            arg${index} \\`
    );
    const body = [
      '        run: |',
      '          echo one \\',
      ...continuations,
      '            last',
      '          git remote set-url origin "https://oauth2:$TOKEN@git.lewismoten.com/kognabo/tile-support.git"',
    ].join('\n');
    const target = credentialTargets(body)[0];

    assert.equal(target.value, 'git.lewismoten.com/kognabo/tile-support');
    assert.equal(body.slice(0, target.index).split('\n').length, 7);
  });

  it('names a PACKAGE_NAME belonging to another package', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Publish package',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        "          PACKAGE_NAME: '@kognabo/tile-support'",
        '        run: npm publish',
      ])
    );

    assertProblems(checkWorkflowAuth([path], identity), [
      'spends its credential on package @kognabo/tile-support',
    ]);
  });

  it('names a package written inline on an npm view', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Fail if package version is already published',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: |',
        '          npm view "@kognabo/tile-support@1.2.3" version',
      ])
    );

    assertProblems(checkWorkflowAuth([path], identity), [
      'spends its credential on package @kognabo/tile-support',
    ]);
  });

  it('follows shell continuations without joining separate literal-scalar commands', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Publish',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: |',
        '          npm publish \\',
        '            "@kognabo/font"',
        '          npm',
        '          publish',
        '          "@kognabo/tile-support"',
      ])
    );

    const targets = credentialTargets(readFileSync(path, 'utf8'));
    assert.equal(targets.length, 1);
    assert.equal(targets[0].value, '@kognabo/font');
    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  it('keeps folded scalar lines as one shell command', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Publish',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: >',
        '          npm',
        '          publish',
        '          "@kognabo/tile-support"',
      ])
    );

    assertProblems(checkWorkflowAuth([path], identity), [
      'spends its credential on package @kognabo/tile-support',
    ]);
  });

  /**
   * A bare `@kognabo/*` mention is not a target. This repo legitimately
   * depends on `@kognabo/lab-controls`, and reporting that would make the rule
   * something people switch off rather than something they fix.
   */
  it('ignores a sibling package that is merely mentioned', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Install dependencies',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: echo "resolves @kognabo/lab-controls from the registry" && npm ci',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * #240. These patterns are unanchored, so before the strip they read a step
   * that was commented out on the way to being replaced - a target that does
   * not exist, reported against a repo that is fine. That is the opposite
   * direction from #232 and #239 and it is only noise, but a gate people learn
   * to scroll past is a gate that stops catching the direction that is not.
   */
  it('does not read a commented-out git remote as a credential target', () => {
    const path = write(
      workflow(CHECKOUT, install(true), [
        '      - name: Push version commit',
        '        env:',
        '          PUSH_TOKEN: ${{ secrets.PUSH_TOKEN }}',
        '        run: |',
        '          # git remote set-url origin "https://oauth2:${PUSH_TOKEN}@git.lewismoten.com/kognabo/tile-support.git"',
        '          echo nothing to push',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  it('does not read a commented-out PACKAGE_NAME as a credential target', () => {
    const path = write(
      workflow(CHECKOUT, install(true), [
        '      - name: Publish package',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        "          # PACKAGE_NAME: '@kognabo/tile-support'",
        "          PACKAGE_NAME: '@kognabo/font'",
        '        run: npm publish',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * The #239 strip reaches the file-level rules too, not only the steps. A
   * whole-line comment is not enough to show that: the `PACKAGE_NAME:` pattern
   * needs its own key, and a note about the old value does not carry one. The
   * target has to be written in a form the pattern actually reads.
   */
  it('does not read a target left behind in a trailing comment', () => {
    const path = write(
      workflow(CHECKOUT, install(true), [
        '      - name: Publish package',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: npm publish "@kognabo/font"  # npm publish "@kognabo/tile-support"',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * The strip blanks lines and cuts a trailing comment off the end of its own
   * line, so it removes characters without removing newlines. A rule that
   * reported against the raw text after matching on the stripped text would
   * still be counting the same number of lines and would look right here; the
   * commented-out block is above the live target so that a strip which dropped
   * lines instead would move the answer.
   */
  it('reports a live target on its own line, below a commented-out one', () => {
    const path = write(
      workflow(CHECKOUT, install(true), [
        '      - name: Publish package',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        "          # PACKAGE_NAME: '@kognabo/atlas'",
        "          PACKAGE_NAME: '@kognabo/tile-support'",
        '        run: npm publish',
      ])
    );
    const problems = checkWorkflowAuth([path], identity);

    assertProblems(problems, [
      'spends its credential on package @kognabo/tile-support',
    ]);
    assert.ok(problems[0].startsWith(`${path}:16:`), problems[0]);
  });

  it('reads the repository and package it compares against from package.json', () => {
    assert.deepEqual(readIdentity('package.json'), identity);
  });

  /**
   * `.npmrc` heredocs name the registry path, not a repository, and the two
   * differ only in what follows the host. Matching the registry would report
   * every publish workflow in the org.
   */
  it('does not read the registry URL as a repository', () => {
    assert.deepEqual(
      credentialTargets(
        '          @kognabo:registry=https://git.lewismoten.com/api/packages/kognabo/npm/'
      ),
      []
    );
  });

  /**
   * #244. #243 widened both registry matchers from a literal space to `\s+`,
   * but only `registryCommand` was given a test: the case it added drives
   * `npm\tview` through `requirementsFor`, which never calls this function.
   * Reverting this half of #243 alone was 0 fail; reverting the other half was
   * 1, which is what the difference between a guarded and an unguarded change
   * looks like from the outside.
   *
   * Every spacing here already works. The point is that it keeps working - the
   * capture is written for the day a workflow spells the package out instead
   * of interpolating `${PACKAGE_NAME}`, and nothing in the tree exercises it
   * until then.
   */
  it('reads a package written inline however the words are spaced', () => {
    const spacings = [
      'npm view "@kognabo/font" version',
      'npm\tview "@kognabo/font" version',
      'npm  view  "@kognabo/font" version',
      'npm publish  "@kognabo/font"',
    ];

    assert.deepEqual(
      spacings.map((command) => credentialTargets(command)[0]?.value),
      spacings.map(() => '@kognabo/font'),
      'a spacing the shell accepts should not change what the gate reads'
    );
  });

  /**
   * The other side of the same band. Four passing spacings bound `\s+` from
   * below and nothing bounds it from above: widening it to `\s*` keeps all
   * four green while making `npmview` a registry command and running the two
   * words of a filename together into a package name. Both of these are one
   * character away from the shipped pattern and neither is a thing a shell
   * would run.
   */
  it('does not read words the shell would not separate', () => {
    const joined = ['npmview "@kognabo/font"', 'npm publish"@kognabo/font"'];

    assert.deepEqual(
      joined.map((command) => credentialTargets(command)),
      joined.map(() => []),
      'the separator is required, not optional'
    );
  });
});

describe('checkoutRepository', () => {
  const identity = {
    package: '@kognabo/font',
    repository: 'git.lewismoten.com/kognabo/font',
  };

  /**
   * #233, raised on #231 and on the sibling port in plugin-event-channel #17.
   *
   * Every token rule passes this step: the checkout carries `PUSH_TOKEN`, and
   * the token is real. It is simply spent on somebody else's repository, which
   * does not 401 - it succeeds next door. Same class as a copied
   * `PACKAGE_NAME`, and the reason `credentialTargets` exists; it just never
   * read the git-side input.
   */
  it('reports a checkout aimed at another repository', () => {
    const path = write(
      workflow([
        '      - name: Checkout',
        '        uses: actions/checkout@v4',
        '        with:',
        '          repository: kognabo/lab-controls',
        '          token: ${{ secrets.PUSH_TOKEN }}',
      ])
    );
    const problems = checkWorkflowAuth([path], identity);

    assertProblems(problems, ['checks out kognabo/lab-controls']);
    assert.ok(problems[0].startsWith(`${path}:7:`), problems[0]);
  });

  /**
   * The line is the input's, not the step's. A checkout is four to six lines
   * and the step header does not say which one is wrong; #250 is a whole
   * ticket about reports that name the wrong line.
   */
  it('names the input line, not the line the step opens on', () => {
    const path = write(
      workflow(CHECKOUT, install(true), [
        '      - name: Checkout the docs',
        '        uses: actions/checkout@v4',
        '        with:',
        '          path: docs',
        '          token: ${{ secrets.PUSH_TOKEN }}',
        '          repository: kognabo/doc-quests',
      ])
    );
    const problems = checkWorkflowAuth([path], identity);

    assertProblems(problems, ['checks out kognabo/doc-quests']);
    assert.ok(problems[0].startsWith(`${path}:17:`), problems[0]);
  });

  it('reports the source line when an unrelated step key is omitted', () => {
    const path = write(
      workflow([
        '      - name: Checkout',
        '        timeout-minutes: 3',
        '        uses: actions/checkout@v4',
        '        with:',
        '          repository: kognabo/lab-controls',
        '          token: ${{ secrets.PUSH_TOKEN }}',
      ])
    );
    const problems = checkWorkflowAuth([path], identity);

    assertProblems(problems, ['checks out kognabo/lab-controls']);
    assert.ok(problems[0].startsWith(`${path}:8:`), problems[0]);
  });

  it('accepts a checkout that names this repository', () => {
    const path = write(
      workflow(
        [
          '      - name: Checkout',
          '        uses: actions/checkout@v4',
          '        with:',
          "          repository: 'kognabo/font'",
          '          token: ${{ secrets.PUSH_TOKEN }}',
        ],
        install(true)
      )
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * `readIdentity` reads `repository.url` from the manifest, so the identity
   * carries a host that a `repository:` input never does. Compared on the last
   * two segments, or every checkout in the repo is reported.
   */
  it('compares the input against the host-less half of the identity', () => {
    assert.equal(
      readIdentity('package.json').repository,
      'git.lewismoten.com/kognabo/font'
    );

    const path = write(
      workflow([
        '      - name: Checkout',
        '        uses: actions/checkout@v4',
        '        with:',
        '          repository: kognabo/font',
        '          token: ${{ secrets.PUSH_TOKEN }}',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path], readIdentity('package.json')), []);
  });

  it('accepts the default checkout, which names no repository at all', () => {
    const path = write(workflow(CHECKOUT, install(true)));

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * `repository:` is an ordinary word. Bounding the read by the step's `with:`
   * block keeps shell out of it - `run:` sits at `with:`'s own indent, so the
   * block has ended by the time the script starts.
   */
  it('does not read a repository line printed by a shell script', () => {
    const path = write(
      workflow(CHECKOUT, install(true), [
        '      - name: Say where this came from',
        '        run: |',
        '          echo "repository: kognabo/lab-controls"',
        '          echo repository: kognabo/tile-support',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * A sibling of `with:`, not an input. `repository:` under a step's `env:` is
   * a variable the step defines, and the checkout above it still uses its own
   * default.
   */
  it('does not read a repository key outside the with block', () => {
    const path = write(
      workflow([
        '      - name: Checkout',
        '        uses: actions/checkout@v4',
        '        env:',
        '          repository: kognabo/lab-controls',
        '        with:',
        '          token: ${{ secrets.PUSH_TOKEN }}',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * `${{ github.repository }}` is the default written out. The others cannot
   * be resolved from the file, and a gate that guesses at an expression
   * reports the repo that is fine - the noise direction of #232 and #239.
   */
  it('does not read a repository input written as an expression', () => {
    const path = write(
      workflow([
        '      - name: Checkout',
        '        uses: actions/checkout@v4',
        '        with:',
        '          repository: ${{ github.repository }}',
        '          token: ${{ secrets.PUSH_TOKEN }}',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * `with:` ends where the next key at its own indent begins. Held from the
   * *inside*, because a `repository:` under a later `env:` is nested deeper
   * than `with:` and a block that never closes reads it as an input.
   */
  it('does not read a repository variable defined after the with block', () => {
    const path = write(
      workflow([
        '      - name: Checkout',
        '        uses: actions/checkout@v4',
        '        with:',
        '          token: ${{ secrets.PUSH_TOKEN }}',
        '        env:',
        '          repository: kognabo/lab-controls',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * A blank line has no indent to compare, so measuring it closes `with:` and
   * loses every input below it. Skipped rather than measured.
   */
  it('reads an input below a blank line in the with block', () => {
    const path = write(
      workflow([
        '      - name: Checkout',
        '        uses: actions/checkout@v4',
        '        with:',
        '          token: ${{ secrets.PUSH_TOKEN }}',
        '',
        '          repository: kognabo/lab-controls',
      ])
    );

    assertProblems(checkWorkflowAuth([path], identity), [
      'checks out kognabo/lab-controls',
    ]);
  });

  it('does not read a commented-out repository input', () => {
    const path = write(
      workflow(
        [
          '      - name: Checkout',
          '        uses: actions/checkout@v4',
          '        with:',
          '#          repository: kognabo/lab-controls',
          '          token: ${{ secrets.PUSH_TOKEN }}',
        ],
        install(true)
      )
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * The input belongs to `actions/checkout`. A `with:` on some other action
   * that happens to take a `repository` is not a checkout and no token of ours
   * is spent on it.
   */
  it('does not read a with block on a step that is not a checkout', () => {
    const path = write(
      workflow(CHECKOUT, install(true), [
        '      - name: Upload',
        '        uses: actions/upload-artifact@v4',
        '        with:',
        '          repository: kognabo/lab-controls',
        '          path: dist',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * #258. A flow mapping is the same input in one line, and reading only the
   * block form left it clean - a miss on the exact shape #233 is about, in a
   * syntax the checker never looked at.
   *
   * One problem, not two. When #258 landed, every flow-form checkout also drew
   * `checks out repository content without PUSH_TOKEN`, because the token rule
   * was an `includes` against the unquoted spelling and flow syntax cannot
   * carry an expression unquoted. That was #259, and it is fixed: the token
   * here is quoted, held, and no longer reported. The count is asserted for
   * that reason - a rule that goes back to reading the quote as absent fails
   * here rather than passing with an extra line nobody reads.
   */
  it('reports a checkout aimed elsewhere in a flow mapping', () => {
    const path = write(
      workflow([
        '      - name: Checkout',
        '        uses: actions/checkout@v4',
        '        with: { repository: kognabo/lab-controls, token: "${{ secrets.PUSH_TOKEN }}" }',
      ])
    );
    const problems = checkWorkflowAuth([path], identity);

    assertProblems(problems, ['checks out kognabo/lab-controls']);
    assert.ok(problems[0].startsWith(`${path}:6:`), problems[0]);
  });

  /**
   * Nothing is reported at all: the repository is this one and the quoted
   * token is read as present (#259). Pinning the count is what makes it an
   * assertion rather than a fixture - a rule that reported every flow mapping
   * would fail here.
   */
  it('accepts a flow mapping that names this repository', () => {
    const path = write(
      workflow(
        [
          '      - name: Checkout',
          '        uses: actions/checkout@v4',
          '        with: { repository: kognabo/font, token: "${{ secrets.PUSH_TOKEN }}" }',
        ],
        install(true)
      )
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * The entries are split on the commas that separate them, not on the commas
   * inside a quoted value. A value carrying `, repository: ...` is the shape
   * that makes the difference visible: split blind and the checker reports a
   * repository nobody checks out, taken from the middle of somebody's `name`.
   *
   * Reported here is `kognabo/font` - this repo, which is clean - because the
   * damage is inventing an entry at all, and the entry that follows it in the
   * mapping is the real one.
   */
  it('does not split a quoted value that carries a comma', () => {
    const path = write(
      workflow(
        [
          '      - name: Checkout',
          '        uses: actions/checkout@v4',
          '        with: { path: "docs, repository: kognabo/lab-controls", repository: kognabo/font, token: "${{ secrets.PUSH_TOKEN }}" }',
        ],
        install(true)
      )
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * The entry after a quoted comma is still read - splitting has to happen,
   * just in the right places.
   */
  it('reads an input after an entry whose value contains a comma', () => {
    const path = write(
      workflow([
        '      - name: Checkout',
        '        uses: actions/checkout@v4',
        '        with: { path: "docs,src", repository: kognabo/lab-controls, token: "${{ secrets.PUSH_TOKEN }}" }',
      ])
    );

    assertProblems(checkWorkflowAuth([path], identity), [
      'checks out kognabo/lab-controls',
    ]);
  });

  /**
   * The guard that skips expressions is reached through the flow form too,
   * not only the block form it was written for.
   */
  it('does not read an expression inside a flow mapping', () => {
    const path = write(
      workflow([
        '      - name: Checkout',
        '        uses: actions/checkout@v4',
        '        with: { repository: "${{ github.repository }}", token: "${{ secrets.PUSH_TOKEN }}" }',
      ])
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  it('does not read a commented-out flow mapping', () => {
    const path = write(
      workflow(
        [
          '      - name: Checkout',
          '        uses: actions/checkout@v4',
          '#        with: { repository: kognabo/lab-controls }',
          '        with:',
          '          token: ${{ secrets.PUSH_TOKEN }}',
        ],
        install(true)
      )
    );

    assert.deepEqual(checkWorkflowAuth([path], identity), []);
  });

  /**
   * The `with:` carries a value, and it is not one this can read - a flow
   * mapping opened on one line and closed on another is the only shape that
   * gets here. Reported rather than passed: #258 was filed about a gate going
   * quiet on a syntax it did not handle, and passing this would be the same
   * defect one syntax further out.
   */
  it('reports a with block it cannot read rather than passing it', () => {
    const path = write(
      workflow([
        '      - name: Checkout',
        '        uses: actions/checkout@v4',
        '        with: {',
        '          repository: kognabo/lab-controls,',
        '          token: "${{ secrets.PUSH_TOKEN }}" }',
      ])
    );
    const problems = checkWorkflowAuth([path], identity);

    assertProblems(problems, ['cannot read this checkout']);
    assert.ok(problems[0].startsWith(`${path}:6:`), problems[0]);
  });

  it('reads a flow mapping directly, without a workflow around it', () => {
    const step = [
      '      - name: Checkout',
      '        uses: actions/checkout@v4',
      '        with: {ref: main, repository: "kognabo/lab-controls"}',
    ].join('\n');

    assert.deepEqual(checkoutRepository(step), {
      value: 'kognabo/lab-controls',
      line: 3,
    });

    assert.equal(
      checkoutRepository(
        [
          '      - name: Checkout',
          '        uses: actions/checkout@v4',
          '        with: { ref: main }',
        ].join('\n')
      ),
      null
    );
  });

  it('reads the input directly, without a workflow around it', () => {
    assert.deepEqual(
      checkoutRepository(
        [
          '      - name: Checkout',
          '        uses: actions/checkout@v4',
          '        with:',
          '          repository: "kognabo/lab-controls"',
        ].join('\n')
      ),
      { value: 'kognabo/lab-controls', line: 4 }
    );

    assert.equal(checkoutRepository('      - run: npm ci'), null);
  });
});


/**
 * The other half of the contract: `.npmrc` is what turns the variable a step
 * defines into a bearer token npm actually sends. Both ends were confirmed
 * against the live registry - a missing or misnamed variable answers
 * `401 Incorrect or missing password`, which is exactly what an
 * unauthenticated read looks like.
 */
describe('checkRegistryDelivery', () => {
  const REGISTRY = 'https://git.lewismoten.com/api/packages/kognabo/npm/';

  function npmrc(...lines) {
    const root = mkdtempSync(join(tmpdir(), 'font-forgejo-npmrc-'));
    const path = join(root, '.npmrc');

    writeFileSync(path, lines.join('\n'));
    return path;
  }

  const GOOD = [
    `@kognabo:registry=${REGISTRY}`,
    '//git.lewismoten.com/api/packages/kognabo/npm/:_authToken=${NODE_AUTH_TOKEN}',
  ];

  it('accepts an npmrc that spends the variable the workflow steps define', () => {
    assert.deepEqual(checkRegistryDelivery([], npmrc(...GOOD)), []);
  });

  it('rejects an npmrc that reads a variable no step sets', () => {
    assertProblems(
      checkRegistryDelivery(
        [],
        npmrc(
          `@kognabo:registry=${REGISTRY}`,
          '//git.lewismoten.com/api/packages/kognabo/npm/:_authToken=${PACKAGE_TOKEN}'
        )
      ),
      [
        'spends `PACKAGE_TOKEN` on https://git.lewismoten.com/api/packages/kognabo/npm, but workflow steps define `NODE_AUTH_TOKEN`',
      ]
    );
  });

  /**
   * The auth line is matched by registry path, not by host, so an auth line
   * one path over leaves the scope npm actually resolves through anonymous.
   */
  it('rejects an auth line written for a registry the scope does not use', () => {
    assertProblems(
      checkRegistryDelivery(
        [],
        npmrc(
          `@kognabo:registry=${REGISTRY}`,
          '//git.lewismoten.com/api/packages/other/npm/:_authToken=${NODE_AUTH_TOKEN}'
        )
      ),
      [
        'scopes packages to https://git.lewismoten.com/api/packages/kognabo/npm but carries no auth line for it',
      ]
    );
  });

  it('rejects an npmrc with no auth line at all', () => {
    assertProblems(
      checkRegistryDelivery([], npmrc(`@kognabo:registry=${REGISTRY}`)),
      ['has no registry auth line', 'carries no auth line for it']
    );
  });

  /**
   * A trailing slash is not a different registry - npm resolves both to the
   * same path - so the rule must not report a workflow for punctuation.
   */
  it('reads a registry with and without its trailing slash as one', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Check whether package version already exists',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '          REGISTRY_URL: https://git.lewismoten.com/api/packages/kognabo/npm',
        '        run: npm view "@kognabo/font" versions',
      ])
    );

    assert.deepEqual(checkRegistryDelivery([path], npmrc(...GOOD)), []);
  });

  it('names a workflow that sends npm at a registry nothing holds a token for', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Publish package',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '          REGISTRY_URL: https://git.lewismoten.com/api/packages/kognabo/npm-v2/',
        '        run: npm publish --registry "${REGISTRY_URL}"',
      ])
    );

    assertProblems(checkRegistryDelivery([path], npmrc(...GOOD)), [
      'sends npm at https://git.lewismoten.com/api/packages/kognabo/npm-v2, which no npm config carries a token for',
    ]);
  });

  it('reads a literal --registry as well as one passed through a variable', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Fail if package version is already published',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: |',
        '          npm view "@kognabo/font@1.2.3" version --registry https://git.lewismoten.com/api/packages/kognabo/npm-v2/',
      ])
    );

    assertProblems(checkRegistryDelivery([path], npmrc(...GOOD)), [
      'npm-v2, which no npm config carries a token for',
    ]);
  });

  /**
   * A workflow may carry its own npmrc, and that copy covers the registry it
   * writes - otherwise the rule would report the publish workflow for the very
   * config that authenticates it.
   */
  it('accepts a registry covered by an npmrc the workflow writes itself', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Write npm auth config',
        '        env:',
        '          PACKAGE_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: |',
        '          cat > ~/.npmrc <<EOF',
        '          @kognabo:registry=https://git.lewismoten.com/api/packages/kognabo/npm-v2/',
        '          //git.lewismoten.com/api/packages/kognabo/npm-v2/:_authToken=${PACKAGE_TOKEN}',
        '          EOF',
        '      - name: Publish package',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '          REGISTRY_URL: https://git.lewismoten.com/api/packages/kognabo/npm-v2/',
        '        run: npm publish --registry "${REGISTRY_URL}"',
      ])
    );

    assert.deepEqual(checkRegistryDelivery([path], npmrc(...GOOD)), []);
  });

  /**
   * The step that writes the config is the step that has to hold the token.
   * The heredoc is unquoted, so the shell expands the variable as it writes -
   * undefined expands to nothing and the file is written with an empty token,
   * which the registry answers exactly as it answers no token at all.
   */
  it('names a written auth config spending a variable its own step never defines', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Write npm auth config',
        '        run: |',
        '          cat > ~/.npmrc <<EOF',
        '          //git.lewismoten.com/api/packages/kognabo/npm/:_authToken=${PACKAGE_TOKEN}',
        '          EOF',
      ])
    );

    assertProblems(checkRegistryDelivery([path], npmrc(...GOOD)), [
      'writes an npm auth config spending `PACKAGE_TOKEN`, which the step never defines',
    ]);
  });

  /**
   * #250. #248 moved this report's slice onto `withoutComments(text)` so it
   * matches the string the index came from, and nothing failed when it was
   * moved back. `withoutComments` blanks characters while keeping the line
   * count, so an index taken from the stripped text lands *earlier* in the raw
   * one - by exactly the bytes the strip removed above it. Slicing the wrong
   * string does not throw and does not change what is reported; it just names
   * a different line.
   *
   * Reaching this report below a comment block needs the auth line to be the
   * first thing after its indent, which in a workflow means a heredoc rather
   * than an `echo "//..."` - the quote breaks the anchor. That is why #250
   * could not get it to fire and filed its reachability as unknown.
   *
   * Nine lines off here, and it grows with the commented-out region: line 9 is
   * inside the block the gate was taught to ignore.
   */
  it('reports a written auth config on its own line, below a commented-out one', () => {
    const path = write(
      workflow(CHECKOUT, [
        '#      - name: Old npm auth config, kept because it documents the old flow',
        '#        env:',
        '#          PACKAGE_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '#        run: |',
        '#          cat > ~/.npmrc <<EOF',
        '#          //git.lewismoten.com/api/packages/kognabo/npm-v2/:_authToken=${PACKAGE_TOKEN}',
        '#          EOF',
        '      - name: Write npm auth config',
        '        run: |',
        '          cat > ~/.npmrc <<EOF',
        '          //git.lewismoten.com/api/packages/kognabo/npm/:_authToken=${PACKAGE_TOKEN}',
        '          EOF',
      ])
    );
    const problems = checkRegistryDelivery([path], npmrc(...GOOD));

    assertProblems(problems, [
      'writes an npm auth config spending `PACKAGE_TOKEN`, which the step never defines',
    ]);
    assert.ok(problems[0].startsWith(`${path}:18:`), problems[0]);
  });

  /**
   * The same move, at the other report in this function. Both live registries
   * below are on line 15; sliced against the raw file the report says 11,
   * which is the commented-out `--registry` - the reader is sent to the exact
   * line the strip exists to hide, and told it is the live one.
   */
  it('reports a live registry on its own line, below a commented-out one', () => {
    const path = write(
      workflow(CHECKOUT, [
        '#      - name: Old publish, kept because it documents the old flow',
        '#        env:',
        '#          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '#        run: npm publish --registry https://git.lewismoten.com/api/packages/kognabo/npm-v0/',
        '      - name: Publish package',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: npm publish --registry https://git.lewismoten.com/api/packages/kognabo/npm-v2/',
      ])
    );
    const problems = checkRegistryDelivery([path], npmrc(...GOOD));

    assertProblems(problems, [
      'sends npm at https://git.lewismoten.com/api/packages/kognabo/npm-v2, which no npm config carries a token for',
    ]);
    assert.ok(problems[0].startsWith(`${path}:15:`), problems[0]);
  });

  const REAL = [
    '.forgejo/workflows/build.yml',
    '.forgejo/workflows/deploy.yml',
    '.forgejo/workflows/publish.yml',
  ];

  /**
   * The gate runs from `verify`, so this is not the only thing holding the
   * real files - but a count is. Every rule here is per step, and a step that
   * stops being recognised stops being checked silently: the run still says
   * "authentication ok", one number lower. Pinning the number turns that into
   * a failure.
   */
  it('checks every checkout and registry step in the real workflows', () => {
    assert.deepEqual(
      checkWorkflowAuth(REAL, readIdentity(), '.npmrc', '.forgejo/workflows'),
      []
    );

    const checked = REAL.flatMap((workflow) =>
      steps(readFileSync(workflow, 'utf8')).filter(
        (step) => requirementsFor(step.body).length > 0
      )
    );

    // 14 since #293 split the tesseract-gated contract tests into their own
    // job, adding a fourth checkout and a fourth `npm ci`. Per file:
    // build.yml 8 (4 jobs x checkout + npm ci), deploy.yml 2, publish.yml 4.
    assert.equal(checked.length, 14);
  });

  /**
   * #240, same direction as the credential-target rules: `--registry` is
   * unanchored, so a commented-out publish sent the gate at a registry the
   * workflow never uses.
   */
  it('does not read a commented-out --registry as a registry nothing covers', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Publish package',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: |',
        '          # npm publish --registry https://git.lewismoten.com/api/packages/kognabo/npm-v2/',
        '          npm publish',
      ])
    );

    assert.deepEqual(checkRegistryDelivery([path], npmrc(...GOOD)), []);
  });

  /**
   * A guard rather than a fix: this already passed, because `registryAuthLines`
   * anchors `//` to the start of the line and the `#` breaks it. #240 asked
   * for that to be deliberate, so it is asserted here and stated there.
   */
  it('does not read a commented-out auth config the step never defines', () => {
    const path = write(
      workflow(CHECKOUT, [
        '      - name: Write npm auth config',
        '        env:',
        '          NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}',
        '        run: |',
        '          cat > ~/.npmrc <<EOF',
        '          # //git.lewismoten.com/api/packages/kognabo/npm/:_authToken=${PACKAGE_TOKEN}',
        '          //git.lewismoten.com/api/packages/kognabo/npm/:_authToken=${NODE_AUTH_TOKEN}',
        '          EOF',
      ])
    );

    assert.deepEqual(checkRegistryDelivery([path], npmrc(...GOOD)), []);
  });

  /**
   * The workflow half of this gate strips comments; this half reads the file
   * as written, and #240 asked for that to be a decision. `//` and `@` each
   * have to be the first thing after the indent, so the `#` that opens an npm
   * config comment breaks both anchors on its own.
   *
   * A guard rather than a fix. It does not distinguish the two designs -
   * running the YAML strip over an npm config would pass this too, because
   * both start by blanking a `#` line. The argument against doing so is that
   * an npm config is not YAML and the rest of `withoutComments` - block
   * scalars, quoted scalars, trailing comments - would be a guess about a
   * second syntax. That is stated in the source, not asserted here.
   */
  it('does not read a commented-out npmrc auth line or scope', () => {
    assert.deepEqual(
      checkRegistryDelivery(
        [],
        npmrc(
          ...GOOD,
          '# @kognabo:registry=https://git.lewismoten.com/api/packages/kognabo/npm-v2/',
          '# //git.lewismoten.com/api/packages/kognabo/npm-v2/:_authToken=${PACKAGE_TOKEN}'
        )
      ),
      []
    );
  });

  it('holds the real workflows to the real npmrc', () => {
    assert.deepEqual(checkRegistryDelivery(REAL, '.npmrc'), []);
  });
});

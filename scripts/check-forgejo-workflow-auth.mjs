import { readdirSync, readFileSync } from 'node:fs';
import { isMap, isScalar, isSeq, parseDocument } from 'yaml';

/**
 * Every workflow step that talks to Forgejo carries its own credential.
 *
 * The registry and the git host both stopped answering anonymously, and a
 * step without a token does not fail where it is missing - it fails at
 * `npm ci` resolving a `@kognabo/*` dependency, at an `npm view` that 401s
 * while deciding whether a version is already published, or at a `git push`
 * that 403s after the release commit already exists locally.
 *
 * So this walks each step and holds it to its own rule, rather than asserting
 * that a literal appears somewhere in the file. A guard that passes when one
 * of `version.yml`'s two `npm ci` steps is authenticated cannot catch a
 * partial regression, and a partial regression is the one that will actually
 * happen: a step copied from an older one, or a second checkout added to a job
 * that already had it.
 */

const WORKFLOW_DIRECTORY = '.forgejo/workflows';

/**
 * The workflows this gate is responsible for.
 *
 * Written down rather than globbed so the list is reviewable in a diff, and
 * cross-checked against the directory by `unlistedWorkflows` so writing it
 * down cannot become a way of leaving one out.
 */
const WORKFLOWS = [
  '.forgejo/workflows/build.yml',
  '.forgejo/workflows/deploy.yml',
  '.forgejo/workflows/publish.yml',
];

/** A string as a pattern that matches only itself. */
const escapeLiteral = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A `key: ${{ secrets.NAME }}` requirement, as the spelling to suggest and the
 * shape to accept.
 *
 * The two are not the same string. Quoting an expression is ordinary YAML, and
 * inside a flow mapping it is *mandatory* - `with: { token: ${{ ... }} }` is
 * not a document, because `{` opens a nested collection. A plain `includes`
 * against the unquoted spelling therefore reported every correctly quoted step
 * as missing a token it was holding, and pushed the reader toward unquoting a
 * value that in flow style cannot be unquoted at all (#259). A gate that
 * cannot be satisfied without breaking the file is a gate people turn off.
 *
 * The quote is captured and backreferenced, so an opening `"` needs the same
 * character to close it and `"${{ secrets.X }}'` stays reported - that is not
 * a value YAML reads either. The key is anchored on a word boundary so
 * `NODE_AUTH_TOKEN` is not answered for by a `MY_NODE_AUTH_TOKEN`.
 *
 * `literal` stays the bare spelling: it is what the message tells someone to
 * write, and the bare form is the one that works in both styles a step is
 * likely to be in.
 */
function tokenRule(key, secret, what) {
  return {
    literal: `${key}: ${secret}`,
    pattern: new RegExp(
      `\\b${escapeLiteral(key)}:[^\\S\\r\\n]+(['"]?)${escapeLiteral(secret)}\\1`
    ),
    what,
  };
}

const PACKAGE_TOKEN = tokenRule(
  'NODE_AUTH_TOKEN',
  '${{ secrets.PACKAGE_TOKEN }}',
  'reaches the Forgejo package registry without PACKAGE_TOKEN'
);
const CHECKOUT_TOKEN = tokenRule(
  'token',
  '${{ secrets.PUSH_TOKEN }}',
  'checks out repository content without PUSH_TOKEN'
);

/**
 * A `run:` block spends the credential under a name of its own choosing -
 * `PUSH_TOKEN` for the release push here, but the rule outlives the name. What
 * matters is that the secret reaches *this* step, so these two rules test for
 * the secret reference rather than for a particular variable name.
 */
/**
 * These two need no widening: the expression *is* the whole pattern, so it is
 * still a substring of itself when a step quotes it. Only the `key: value`
 * rules above could be broken by a quote, which is the correction #259's own
 * list needs - it named all three.
 */
function secretRule(secret, what) {
  return { literal: secret, pattern: new RegExp(escapeLiteral(secret)), what };
}

const PUSH_SECRET = secretRule(
  '${{ secrets.PUSH_TOKEN }}',
  'answers a git credential prompt for the Forgejo host, so it spends a token it must be given'
);
const PACKAGE_SECRET = secretRule(
  '${{ secrets.PACKAGE_TOKEN }}',
  'writes an npm auth config for the Forgejo registry, so it spends a token it must be given'
);

/**
 * The package-client subcommands that resolve a `@kognabo/*` name, and so
 * spend a registry credential. npm, pnpm, and yarn all read `.npmrc`.
 *
 * Spelled out including npm's own aliases because the rule has to match what
 * someone *types*, not the canonical name in the docs. `npm i` is the
 * shorthand everybody actually uses and it 401s exactly like `npm ci` does
 * against this repo's `.npmrc`:
 *
 *     $ NODE_AUTH_TOKEN='' npm i --dry-run    # @kognabo/lab-controls ^1.5.0
 *     npm error code E401
 *
 * Same for `npm add` and `npm install`. The rest are npm's documented aliases
 * for those two commands (`npm help install`, `npm help ci`); they cost a word
 * each and the alternative is a gate that a two-character edit walks past.
 * `run`, `version` and `pack` are absent on purpose - they touch no registry.
 */
const REGISTRY_SUBCOMMANDS = [
  // install
  'install',
  'i',
  'in',
  'ins',
  'inst',
  'instal',
  'isnt',
  'isnta',
  'isntal',
  'isntall',
  'add',
  // clean install
  'ci',
  'clean-install',
  'ic',
  'install-clean',
  'isntall-clean',
  // dependency maintenance
  'update',
  'dedupe',
  'outdated',
  // read and write the registry directly
  'publish',
  'view',
];

/**
 * Where a step's own text stops.
 *
 * A step owns the lines indented under it. The first line back at or outside
 * its own indent belongs to something else - a sibling step, the job's
 * `env:`, or the next job entirely - so the body ends there rather than
 * running on to the next `- name:`. Without this a step that is *last in its
 * job* swallows the following job's job-level `env:`, and an unauthenticated
 * `npm ci` passes on a token that is not in scope for it.
 *
 * Blank lines and comments carry no structure, so they are stepped over
 * instead of ending the body: a `run: |` block is free to leave a paragraph
 * break, and a comment is indented to taste. A sibling list item at the step's
 * own indent does end it whether or not the start matcher recognises it - a
 * step may lead with any key, `- id:` and `- if:` among them - which is why
 * the comparison is `<=` and not `<`. The boundary is the indent itself, not
 * the set of starts we happened to match.
 */
/**
 * A block scalar's opening line: `run: |`, `script: >-`, and the like.
 *
 * The indicator has to be the last thing on the line for the lines below it to
 * be content, so the only thing allowed after it is a comment - and one is
 * allowed, because `run: | # install` is legal YAML and a header this misses
 * would hand a shell body to the comment stripper as if it were YAML.
 */
const BLOCK_SCALAR_HEADER = /^(\s*(?:- )?)[^\s#][^:]*:[ \t]*[|>][-+]?[0-9]*[ \t]*(?:#.*)?$/;

/**
 * A YAML line with its trailing comment taken off.
 *
 * A `#` opens a comment only where YAML says one may open: at the start of the
 * line or after whitespace, and outside a quoted scalar. So the two forms #239
 * named as the reason the whole-line strip stopped where it did are both left
 * whole -
 *
 *     run: sed -i "s/#comment//" file
 *     run: curl "https://example.test/x#frag"
 *
 * - the first because the `#` follows a `/`, the second for the same reason.
 * A quoted scalar is one that *opens* with a quote, which is what YAML means
 * by quoted; a quote partway through a plain scalar is an ordinary character
 * and does not protect a ` #` after it, exactly as YAML does not.
 */
function withoutTrailingComment(line) {
  let quote = null;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];

    if (quote === "'") {
      if (character === "'") {
        if (line[index + 1] === "'") index += 1;
        else quote = null;
      }
      continue;
    }

    if (quote === '"') {
      if (character === '\\') index += 1;
      else if (character === '"') quote = null;
      continue;
    }

    if (character === '#' && (index === 0 || /[ \t]/.test(line[index - 1]))) {
      return line.slice(0, index).trimEnd();
    }

    if (character === '"' || character === "'") {
      const before = line.slice(0, index).trimEnd();
      if (before === '' || before.endsWith(':') || before.endsWith('-')) {
        quote = character;
      }
    }
  }

  return line;
}

/**
 * A step's text with its comments taken out.
 *
 * Every rule below is an `includes` against a literal, so a line YAML never
 * reads still answers for one. The person who comments a token out while
 * chasing a 401 leaves behind
 *
 *     # NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}
 *
 * which satisfies the registry rule exactly as the live line did, and the job
 * 401s anyway - so the gate is quietest precisely when someone is mid-way
 * through breaking it. The same line read the other way is just as wrong: a
 * step whose `run: npm ci` is commented out reaches no registry, and holding
 * it to a token it no longer needs is a false report. So this is applied to
 * what a step *needs* as well as to what it carries, and a step commented out
 * in full stays silent from both ends.
 *
 * `bodyEnd` already recognises a comment line - it steps over them when
 * bounding a body - so this is that same recognition applied to a body's
 * contents rather than to its edges.
 *
 * A comment that *follows* a value on the same line is the same defect one
 * line narrower (#239), and is taken off too - but only on lines YAML actually
 * reads as YAML. Inside a `run: |` block the text is shell, `#` is whatever
 * the shell says it is, and a heredoc may carry a `#` that is nobody's
 * comment; those lines are left exactly as written. The block is bounded by
 * indentation, the same way `bodyEnd` bounds a step, so a sibling key ends it
 * and no rule reads past its own step.
 *
 * Whole comment lines are blanked rather than dropped, in a block or out of
 * one, so a step's remaining lines cannot be joined into text that was never
 * written - and a `#` line inside a heredoc goes with them, which is accepted
 * rather than worked around: what these rules look for is a secret reference,
 * and a line that begins with `#` does not carry one to anybody.
 *
 * Applied to whole workflow files as well as to single steps (#240). The rules
 * that read a file rather than a step - the empty-`NODE_AUTH_TOKEN` test,
 * `credentialTargets`, `registryAuthLines`, `namedRegistries` - had the same
 * defect in the opposite direction: they reported on steps that were commented
 * out, which is noise rather than a hole, and noise is how a gate stops being
 * read. Whole-file use is the stronger one, because the block-scalar bound
 * starts at the top of the document instead of at whichever step the caller
 * happened to slice.
 *
 * Lines are blanked rather than dropped and a trailing comment is cut from the
 * end of its own line, so every line number and every offset within a kept
 * prefix survives the strip. Callers report positions against the stripped
 * text they matched on; `text.slice(0, index)` counts the same lines either
 * way, and mixing the two strings is the only way to get this wrong.
 */
export function withoutComments(body) {
  let blockIndent = null;

  return body
    .split('\n')
    .map((line) => {
      const content = line.trimStart();
      const indent = line.length - content.length;

      if (content === '') return line;
      if (content.startsWith('#')) return '';

      if (blockIndent !== null && indent > blockIndent) return line;
      blockIndent = null;

      const header = BLOCK_SCALAR_HEADER.exec(line);
      if (header) blockIndent = header[1].length;

      return withoutTrailingComment(line);
    })
    .join('\n');
}

/**
 * Steps in `jobs.*.steps`, read structurally so other YAML sequences and
 * nested `run:` values cannot become workflow steps. The parser also rejects
 * malformed documents and duplicate keys instead of guessing which spelling
 * Forgejo will use.
 */
function workflowSteps(text) {
  const document = parseDocument(text, { prettyErrors: false, uniqueKeys: true });
  if (document.errors.length > 0) {
    return { errors: document.errors.map((error) => error.message), steps: [] };
  }

  const jobs = document.get('jobs', true);
  if (!isMap(jobs)) return { errors: [], steps: [] };

  const found = [];
  for (const job of jobs.items) {
    if (!isMap(job.value)) continue;
    const jobSteps = job.value.get('steps', true);
    if (!isSeq(jobSteps)) continue;

    for (const step of jobSteps.items) {
      if (!isMap(step)) continue;
      const offset = step.range?.[0] ?? 0;
      const pairs = new Map(
        step.items.map((pair) => [String(pair.key?.toJSON()), pair])
      );
      const uses = pairs.get('uses')?.value?.toJSON();
      const keys = ['name', 'uses', 'run', 'env'];
      if (typeof uses === 'string' && uses.startsWith('actions/checkout@')) {
        keys.push('with');
      }
      const body = keys
        .map((key) => pairs.get(key))
        .filter(Boolean)
        .map((pair) =>
          text.slice(pair.key.range?.[0] ?? 0, pair.value.range?.[1] ?? text.length)
        )
        .join('\n');
      const withPair = pairs.get('with');
      const repositoryPair = isMap(withPair?.value)
        ? withPair.value.items.find(
            (pair) => String(pair.key?.toJSON()) === 'repository'
          )
        : null;
      const lineAt = (range) =>
        range === undefined
          ? null
          : text.slice(0, range).split('\n').length;

      found.push({
        line: lineAt(offset),
        withLine: lineAt(withPair?.key?.range?.[0]),
        repositoryLine: lineAt(repositoryPair?.key?.range?.[0]),
        body: withoutComments(body),
      });
    }
  }

  return { errors: [], steps: found };
}

/**
 * Workflow steps read by the YAML parser instead of guessed from indentation.
 *
 * Shell commands remain text because their syntax is not YAML. The parser
 * identifies each step and the source ranges of its relevant direct fields;
 * command-specific rules then inspect only those fields.
 */
export function steps(text) {
  const parsed = workflowSteps(text);
  if (parsed.errors.length > 0) throw new Error(parsed.errors.join('\n'));
  return parsed.steps;
}

/**
 * Read job-level container credentials; they are outside `steps`.
 *
 * "No container here" and "there is something here and I cannot read it" are
 * different answers, and returning `[]` for both is what #369 is about: an
 * empty result is also what a walk that never started produces, and the caller
 * cannot tell the two apart. Every path that gives up now says so with
 * `unreadable`, the same distinction `checkoutRepository` already makes for a
 * step's `with:` inputs, and the caller turns it into a problem rather than a
 * silence.
 */
export function containerCredentials(text) {
  const document = parseDocument(text, { prettyErrors: false, uniqueKeys: true });
  if (document.errors.length > 0) {
    return [{ line: null, unreadable: document.errors.map((error) => error.message).join('; ') }];
  }
  const jobs = document.get('jobs', true);
  if (jobs === undefined) return [];
  if (!isMap(jobs)) return [{ line: null, unreadable: 'jobs: is not a mapping of jobs' }];

  return jobs.items.flatMap((job) => {
    const line = job.key?.range?.[0] === undefined
      ? null
      : text.slice(0, job.key.range[0]).split('\n').length;
    if (!isMap(job.value)) {
      return [{ line, unreadable: 'the job body is not a mapping' }];
    }
    const container = job.value.get('container', true);
    if (container === undefined) return [];
    if (isScalar(container)) {
      return [{ line, image: container.toJSON(), username: undefined, password: undefined }];
    }
    if (!isMap(container)) {
      return [{ line, unreadable: 'container: is neither an image string nor a mapping' }];
    }
    const credentials = container.get('credentials', true);
    return [{
      line,
      image: container.get('image', true)?.toJSON(),
      username: isMap(credentials) ? credentials.get('username', true)?.toJSON() : undefined,
      password: isMap(credentials) ? credentials.get('password', true)?.toJSON() : undefined,
    }];
  });
}

/**
 * A shell line with its trailing comment taken off.
 *
 * Block-scalar contents are shell, not YAML, so `withoutTrailingComment`'s rule
 * is the wrong one here: it only opens a quoted scalar at the *start* of a
 * value, because that is what YAML means by quoted. Shell has no such notion -
 * a quote opens a string wherever it appears - so under the YAML rule
 *
 *     echo "build #1" && git push https://oauth2:${{ secrets.PUSH_TOKEN }}@...
 *
 * cuts at the `#` inside the string and throws away the credential to its
 * right, reporting a step that is correctly authenticated. The `#` still only
 * opens a comment at line start or after whitespace, which is the #239 rule and
 * the only thing that leaves `x#frag` and `s/#comment//` whole; `\` escapes the
 * next character, and a single-quoted string takes no escapes at all.
 */
function withoutShellComment(line) {
  let quote = null;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];

    if (quote === "'") {
      if (character === "'") quote = null;
      continue;
    }

    if (quote === '"') {
      if (character === '\\') index += 1;
      else if (character === '"') quote = null;
      continue;
    }

    if (character === '\\') {
      index += 1;
      continue;
    }

    if (character === '#' && (index === 0 || /[ \t]/.test(line[index - 1]))) {
      return line.slice(0, index).trimEnd();
    }

    if (character === '"' || character === "'") quote = character;
  }

  return line;
}

/** Remove shell comments from block-scalar contents when validating credentials. */
function withoutBlockScalarComments(body) {
  let blockIndent = null;

  return body
    .split('\n')
    .map((line) => {
      const content = line.trimStart();
      const indent = line.length - content.length;

      if (blockIndent !== null) {
        if (content === '') return line;
        if (content.startsWith('#')) return '';
        if (indent > blockIndent) return withoutShellComment(line);
        blockIndent = null;
      }

      const header = BLOCK_SCALAR_HEADER.exec(line);
      if (header) blockIndent = header[1].length;
      return line;
    })
    .join('\n');
}

/**
 * A shell command written across lines, put back on one.
 *
 * A trailing backslash is the only thing that makes two lines one command, so
 * it is the only thing that joins them here. `npm \<newline> ci` is an install
 * and has to be gated as one; two lines that merely follow each other are two
 * commands, and `npm` alone on a line is not even a valid one.
 *
 * The distinction is the whole reason the matcher below stops at the end of a
 * line. A matcher free to cross a newline reads
 *
 *     npm
 *     update
 *
 * as `npm update` and reports a step as needing a token it never spends. That
 * direction is loud rather than dangerous, but it is still wrong - and simply
 * dropping back to a literal space would leave the backslash form uncovered,
 * which it already is: `\s` does not match the backslash that precedes the
 * break, so the reach across a newline never covered a real continuation.
 * Joining first settles both at once.
 *
 * Applied to a step's body for matching only. Nothing downstream sees the
 * joined text, so the `includes` rules still read the file as it is written.
 */
export function joinContinuations(body) {
  return body.replace(/[^\S\r\n]*\\\r?\n[^\S\r\n]*/g, ' ');
}

/**
 * `[^\S\r\n]` rather than `\s`: any whitespace *within* a line.
 *
 * Tabs and runs of spaces are the same command as a single space and are
 * matched; a line break is not, because by the time text reaches here the only
 * line breaks left are the ones that separate one command from the next.
 */
const PACKAGE_CLIENT_SUBCOMMANDS = [
  ...REGISTRY_SUBCOMMANDS,
  'up',
  'upgrade',
  'info',
].join('|');

/**
 * A command shape that is meaningful before its client is known.
 *
 * `add`, `view`, and `update` identify registry work only after the first
 * word has identified npm, pnpm, yarn, or bun. Used as a client detector they
 * are ordinary shell: `git add`, `docker publish`, and `echo update` must not
 * turn every workflow that happens to use those words into a package-policy
 * failure (#234).
 */
const UNKNOWN_CLIENT_INSTALL_SUBCOMMANDS = [
  'install',
  'i',
  'in',
  'ins',
  'inst',
  'instal',
  'isnt',
  'isnta',
  'isntal',
  'isntall',
  'ci',
  'clean-install',
  'ic',
  'install-clean',
  'isntall-clean',
].join('|');

const registryCommand = new RegExp(
  `(?:\\b(?:npm|pnpm)[^\\S\\r\\n]+(?:${PACKAGE_CLIENT_SUBCOMMANDS})\\b|` +
    `\\b(?:yarn|yarnpkg)(?:[^\\S\\r\\n]+(?:${PACKAGE_CLIENT_SUBCOMMANDS})\\b|` +
    `[^\\S\\r\\n]+--(?:frozen-lockfile|immutable)\\b|` +
    `(?=[^\\S\\r\\n]*(?:\\r?\\n|$)))|` +
    `\\bbun[^\\S\\r\\n]+(?:${PACKAGE_CLIENT_SUBCOMMANDS})\\b)`
);

/**
 * Package clients that cannot spend this repository's registry credentials.
 *
 * The rule below exists to catch an *npm-compatible* client adopted without a
 * policy decision, because those read this repo's `.npmrc` and its
 * `NODE_AUTH_TOKEN`. These do not: they are system and other-language package
 * managers, so their registry access is not this gate's to account for.
 * `composer` is PHP and `brew` is macOS - same class as the `apt`/`pip` pair
 * that was here first, and both were reported as unrecognised clients in
 * `internet-radio`'s `ci.yml` with no fix available at the reported line
 * (#303).
 */
const NON_NPM_PACKAGE_CLIENTS = [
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
].join('|');

/**
 * A package-looking install command whose client is not in `registryCommand`.
 *
 * The known-client list is deliberately finite: npm-compatible clients share
 * this repository's `.npmrc`, but a new client is not safe to assume
 * compatible. Reporting it makes the policy choice explicit instead of
 * silently exempting the first workflow that adopts it (#234).
 *
 * Global: a `run: |` block can invoke two unknown clients, and reporting only
 * the first hides the second until the first is fixed (#303).
 */
const unknownPackageClientCommand = new RegExp(
  `^\\s*(?!(?:npm|pnpm|yarn|yarnpkg|bun|${NON_NPM_PACKAGE_CLIENTS})\\b)([A-Za-z][A-Za-z0-9_-]*)` +
    `[^\\S\\r\\n]+(?:${UNKNOWN_CLIENT_INSTALL_SUBCOMMANDS})\\b`,
  'gm'
);

/**
 * Unlike every other requirement, this one is not satisfiable by the step it
 * names. The others are cleared by the step carrying their `literal`; this one
 * is cleared only by editing this file, so the message says which file (#303).
 * The step position is still worth printing - it is where the evidence is.
 */
const GATE_SCRIPT = 'scripts/check-forgejo-workflow-auth.mjs';

const UNKNOWN_PACKAGE_CLIENT = {
  literal: 'a supported package-client rule',
  problem(client) {
    return (
      `uses unrecognised package client ${client}; ` +
      `no edit to this step clears this - either add ${client} to NON_NPM_PACKAGE_CLIENTS ` +
      `in ${GATE_SCRIPT} if it cannot spend this repo's registry credentials, ` +
      `or give it a package-client rule there if it can`
    );
  },
};

/**
 * What a step needs, keyed off what it *does* rather than what it is called,
 * so renaming "Install dependencies" does not quietly exempt it.
 *
 * A list rather than a single answer: a step can talk to two things, and
 * first-match-wins would silently check only whichever rule happened to be
 * written first.
 */
export function requirementsFor(body) {
  const required = [];
  const commands = joinContinuations(body).replace(/^\s*(?:-\s*)?run:\s*/gm, '');

  if (/uses: actions\/checkout@/.test(body)) required.push(CHECKOUT_TOKEN);
  if (registryCommand.test(commands)) {
    required.push(PACKAGE_TOKEN);
  }
  // `matchAll` rather than `exec`: it clones the regex, so the `g` flag's
  // `lastIndex` does not carry from one call to the next. Deduplicated because
  // a step that runs the same unknown client twice has one problem, not two.
  const unknownClients = new Set(
    [...commands.matchAll(unknownPackageClientCommand)].map((match) => match[1])
  );
  for (const client of unknownClients) {
    required.push({ ...UNKNOWN_PACKAGE_CLIENT, client });
  }
  if (/GIT_ASKPASS=|https:\/\/oauth2:/.test(body)) required.push(PUSH_SECRET);
  if (/_authToken=/.test(body)) required.push(PACKAGE_SECRET);

  return required;
}

/**
 * Who the credential is spent against.
 *
 * A token that is present, valid and aimed at the wrong repository does not
 * fail - it succeeds somewhere else, and nothing about that is anonymous, so
 * the token rules above cannot see it.
 *
 * This is not hypothetical - `tile-support`'s `main` still spends its tokens
 * on `kognabo/plugin-event-channel`, the repo its workflows were copied from,
 * so a tag pushed there would publish someone else's package. Nothing 401s;
 * the write lands next door. Workflow files travel between these repos by
 * copy, which is exactly why each one has to state who it is.
 *
 * Read from `package.json` rather than written down here, so the answer moves
 * with the repo instead of becoming a second thing to keep in sync.
 */
export function readIdentity(manifestPath = 'package.json') {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

  return {
    package: manifest.name,
    repository: (manifest.repository?.url ?? '')
      .replace(/^https?:\/\//, '')
      .replace(/\.git$/, ''),
  };
}

/**
 * Only unambiguous targets. A bare `@kognabo/*` mention is not enough to go on
 * - a repo may legitimately name a sibling it depends on - so this reads the
 * three places a workflow states what it is acting *on*: the authenticated git
 * remote, the `PACKAGE_NAME` a registry step is handed, and a package named
 * inline on an `npm view`/`npm publish`.
 *
 * None of the three patterns is anchored to the start of a line, so all three
 * read a commented-out one. Callers hand this `withoutComments(text)` rather
 * than the raw file (#240) - see the note there for why the responsibility
 * sits with the caller and not in here.
 */
export function credentialTargets(text) {
  const found = [];
  const lines = withoutComments(text).split('\n');
  let scalar = null;
  const searchable = lines
    .map((line, index) => {
      const content = line.trimStart();
      const indent = line.length - content.length;

      if (scalar && content !== '' && !content.startsWith('#') && indent <= scalar.indent) {
        scalar = null;
      }
      if (!scalar) {
        const header = /^(\s*)[^#\n]+:\s*([|>])(?:[+-]\d*)?\s*$/.exec(line);
        if (header) scalar = { indent: header[1].length, folded: header[2] === '>' };
      }

      const last = index === lines.length - 1;
      const separator = last ? '' : '\n';

      if (last || !scalar || scalar.folded) return line + separator;
      if (/\\[ \t]*$/.test(line)) return line + separator;
      return `${line}\0`;
    })
    .join('')
    .replace(/\\[ \t]*\r?\n[ \t]*/g, (match) => ' '.repeat(match.length));

  for (const match of searchable.matchAll(
    /https:\/\/oauth2:[^@\s]*@([^/\s"']+\/[^/\s"']+\/[^/\s"']+?)(?:\.git)?["'\s]/g
  )) {
    found.push({ kind: 'repository', value: match[1], index: match.index });
  }

  for (const match of searchable.matchAll(/PACKAGE_NAME:\s*'([^']+)'/g)) {
    found.push({ kind: 'package', value: match[1], index: match.index });
  }

  for (const match of searchable.matchAll(
    /npm\s+(?:view|publish)\s+"(@[^"@\s]+\/[^"@\s]+)/g
  )) {
    found.push({ kind: 'package', value: match[1], index: match.index });
  }

  return found;
}

/**
 * One `repository:` input, in whichever `with:` form carried it.
 *
 * Anchored so the key is a key: `repository` is the tail of no other
 * `actions/checkout` input, but a loose match would also read the
 * `repository` in a longer word, and this text has already been trimmed of
 * the indent that would otherwise hold it apart.
 *
 * An input written as an expression is skipped. `${{ github.repository }}` is
 * the default spelled out, and nothing here can resolve the ones that are not.
 */
function repositoryInput(content) {
  const input = /^repository:[ \t]*(?:'([^']*)'|"([^"]*)"|(.+?))[ \t]*$/.exec(
    content
  );
  const value = input?.[1] ?? input?.[2] ?? input?.[3];

  if (value === undefined || value.includes('${{')) return undefined;
  return value;
}

/**
 * The entries of a flow mapping's body, split on the commas that separate
 * them rather than on every comma.
 *
 * Quotes are the only thing counted, and they are counted for one reason: a
 * quoted value carrying `, repository: ...` inside it would otherwise be split
 * into an entry that reads as an input nobody wrote. Every other over-split is
 * harmless - `repositoryInput` anchors on the key, so a fragment either still
 * begins `repository:` with the same value behind it or is ignored - which is
 * why brace depth is *not* tracked here despite expressions carrying braces.
 * Tracking it was equivalent under every test in this file.
 */
function flowEntries(body) {
  const entries = [];
  let quote = null;
  let start = 0;

  for (const [index, character] of [...body].entries()) {
    if (quote !== null) {
      if (character === quote) quote = null;
      continue;
    }

    if (character === "'" || character === '"') quote = character;
    else if (character === ',') {
      entries.push(body.slice(start, index));
      start = index + 1;
    }
  }

  entries.push(body.slice(start));
  return entries;
}

/**
 * The git-side target, which `credentialTargets` cannot see.
 *
 * `actions/checkout` defaults to the repository the workflow is in, so the
 * token rules reading "a checkout carries `PUSH_TOKEN`" are enough for the
 * default. A `repository:` input moves the checkout somewhere else, and a
 * valid token aimed somewhere else does not fail - it succeeds next door
 * (#233). That is the same class as a copied `PACKAGE_NAME`, so it belongs
 * beside it rather than in the presence rules.
 *
 * Bounded by the step's `with:` rather than matched loose, because
 * `repository:` is an ordinary word: `echo repository: kognabo/lab-controls`
 * inside a `run: |` is shell output, not a checkout target, and `run:` sits at
 * `with:`'s own indent so the block ends before it.
 *
 * Both spellings of `with:` are read (#258). The block form bounds its inputs
 * by indent; a flow mapping bounds them with braces on the `with:` line
 * itself. Reading only the block form left `with: { repository: ... }` clean,
 * which is a miss on the exact input #233 is about.
 *
 * A `with:` that carries a value this cannot read - a flow mapping opened on
 * one line and closed on another is the only shape that reaches it - is
 * reported rather than passed. The alternative is the silence #258 was filed
 * about, one syntax further out: a gate that says nothing is indistinguishable
 * from a gate that found nothing.
 */
export function checkoutRepository(body) {
  if (!/uses:\s*actions\/checkout@/.test(body)) return null;

  let withIndent = null;

  for (const [index, line] of body.split('\n').entries()) {
    const content = line.trimStart();
    if (content === '') continue;
    const indent = line.length - content.length;

    if (withIndent !== null) {
      if (indent > withIndent) {
        const value = repositoryInput(content);

        if (value === undefined) continue;
        return { value, line: index + 1 };
      }

      withIndent = null;
    }

    const opened = /^with:[ \t]*(.*?)[ \t]*$/.exec(content);
    if (opened === null) continue;

    const inline = opened[1];

    if (inline === '') {
      withIndent = indent;
      continue;
    }

    const mapping = /^\{(.*)\}$/.exec(inline);

    if (mapping === null) return { unreadable: inline, line: index + 1 };

    for (const entry of flowEntries(mapping[1])) {
      const value = repositoryInput(entry.trim());

      if (value !== undefined) return { value, line: index + 1 };
    }
  }

  return null;
}

/**
 * The variable the workflow steps hand the token to.
 *
 * Every registry rule above certifies that a step defines this - but a step
 * defining an environment variable is not the same as npm spending it. The
 * bridge is `.npmrc`, and it is a file the rules above never open.
 */
const AUTH_VARIABLE = 'NODE_AUTH_TOKEN';

/** Registries differ by path, not by trailing slash; npm treats the two alike. */
function registryKey(url) {
  return url.replace(/\/+$/, '');
}

/**
 * The `_authToken` lines in an npm config, and the variable each spends.
 *
 * Leading whitespace is allowed because a workflow writes one of these into
 * `~/.npmrc` from an indented heredoc, and that copy is as load-bearing as the
 * one checked into the repo.
 *
 * A commented-out auth line is not read, and that is deliberate rather than
 * lucky (#240): `//` has to be the first thing after the indent, so the `#` or
 * `;` that opens an npm config comment breaks the anchor. The same anchoring
 * does the same job for `scopedRegistries` below. It is what lets both keep
 * reading `.npmrc` as written while the workflow rules strip comments first -
 * an npm config is not YAML, and running a YAML comment stripper over one
 * would be a guess about a second syntax rather than a fix.
 */
export function registryAuthLines(text) {
  return [
    ...text.matchAll(
      /^[ \t]*\/\/(\S+?):_authToken=\$\{([A-Za-z_][A-Za-z0-9_]*)\}/gm
    ),
  ].map((match) => ({
    registry: registryKey(`https://${match[1]}`),
    variable: match[2],
    index: match.index,
  }));
}

/** The registry a scope resolves to, as `@scope:registry=` states it. */
export function scopedRegistries(text) {
  return [...text.matchAll(/^[ \t]*@[^\s:]+:registry=(\S+)/gm)].map((match) =>
    registryKey(match[1])
  );
}

/**
 * The registries a workflow names outright.
 *
 * A step that passes `--registry` is not covered by the scope line: it is
 * asking for a specific host and path, and if `.npmrc` has no auth line at
 * that exact path npm sends nothing and the registry answers 401. Both forms
 * are read - the literal on the command line, and the `REGISTRY_URL` a step
 * defines and then interpolates - because the second is the one this repo
 * actually uses and a literal is what it would decay into.
 *
 * The `--registry` form is unanchored and reads a commented-out one, so this
 * takes stripped text from its caller too (#240).
 */
export function namedRegistries(text) {
  const found = [];

  for (const match of text.matchAll(/--registry\s+"?(https:\/\/[^\s"']+)/g)) {
    found.push({ value: registryKey(match[1]), index: match.index });
  }

  for (const match of text.matchAll(
    /^[ \t]*REGISTRY_URL:\s*"?(https:\/\/[^\s"']+)/gm
  )) {
    found.push({ value: registryKey(match[1]), index: match.index });
  }

  return found;
}

/**
 * Whether the token a step defines ever reaches npm.
 *
 * `NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}` on a step is worth exactly
 * what `.npmrc` does with it. Rename the variable on either side and npm
 * substitutes nothing, sends an empty bearer token, and the registry answers
 * `401 Incorrect or missing password` - which is what an unauthenticated read
 * looked like before any of this was fixed, from a workflow file that now
 * reads as fully authenticated. The same is true one path over: an auth line
 * written for a registry the workflow does not use covers nothing.
 *
 * So this holds the two files to each other rather than to a literal:
 *
 * - every auth line in the repo `.npmrc` spends `AUTH_VARIABLE`, because that
 *   is the name the workflow steps define;
 * - the scope's own registry has an auth line, or `npm ci` resolves
 *   `@kognabo/*` anonymously however many tokens the step was handed;
 * - every registry a workflow names outright is one that some `.npmrc` - the
 *   repo's, or one the workflow writes itself - carries a token for.
 *
 * The workflow half reads `withoutComments(text)`; the `.npmrc` half reads the
 * file as written. See `registryAuthLines` for why the two differ.
 */
export function checkRegistryDelivery(workflows, npmrcPath = '.npmrc') {
  const problems = [];
  const npmrc = readFileSync(npmrcPath, 'utf8');
  const repoAuth = registryAuthLines(npmrc);

  if (repoAuth.length === 0) {
    problems.push(
      `${npmrcPath} has no registry auth line, so no token a workflow defines can reach npm`
    );
  }

  for (const line of repoAuth) {
    if (line.variable === AUTH_VARIABLE) continue;

    problems.push(
      `${npmrcPath}: spends \`${line.variable}\` on ${line.registry}, but workflow steps define \`${AUTH_VARIABLE}\``
    );
  }

  const covered = new Set(repoAuth.map((line) => line.registry));

  for (const registry of scopedRegistries(npmrc)) {
    if (covered.has(registry)) continue;

    problems.push(
      `${npmrcPath}: scopes packages to ${registry} but carries no auth line for it`
    );
  }

  for (const workflow of workflows) {
    const text = readFileSync(workflow, 'utf8');
    const yaml = withoutComments(text);
    const written = registryAuthLines(yaml);

    for (const line of written) {
      const step = steps(text).find((candidate) =>
        candidate.body.includes(`:_authToken=\${${line.variable}}`)
      );

      if (step?.body.includes(`${line.variable}: `)) continue;

      problems.push(
        `${workflow}:${yaml.slice(0, line.index).split('\n').length}: writes an npm auth config spending \`${line.variable}\`, which the step never defines`
      );
    }

    const here = new Set([...covered, ...written.map((line) => line.registry)]);

    for (const registry of namedRegistries(yaml)) {
      if (here.has(registry.value)) continue;

      problems.push(
        `${workflow}:${yaml.slice(0, registry.index).split('\n').length}: sends npm at ${registry.value}, which no npm config carries a token for`
      );
    }
  }

  return problems;
}

/**
 * Workflow files the list above does not name.
 *
 * Every rule in this file is applied per workflow, to a list of workflows
 * written by hand. That list is the one part of the gate nothing checks: add
 * `release.yml` next to the three below and it is not partially covered, it is
 * invisible - no checkout rule, no registry rule, no identity check, and a
 * green gate reporting on the files it already knew about. The failure mode is
 * the opposite of the one the per-step rules were written for, and it is the
 * more likely of the two, because adding a workflow is a normal thing to do
 * and updating a constant in a script is not.
 *
 * Only `.yml`/`.yaml` are read: the directory also holds nothing else today,
 * but a stray `README.md` is not a workflow and reporting it would train
 * people to ignore this.
 *
 * `checkWorkflowAuth` only applies this rule when it is handed a directory,
 * which is how the direct run calls it. A caller checking one workflow it
 * wrote itself is not making a claim about what else is on disk, and reporting
 * the real files at it would be noise rather than a finding.
 */
export function unlistedWorkflows(
  workflows,
  directory = WORKFLOW_DIRECTORY,
  read = readdirSync
) {
  const listed = new Set(workflows);

  return read(directory)
    .filter((entry) => /\.ya?ml$/.test(entry))
    .map((entry) => `${directory}/${entry}`)
    .filter((path) => !listed.has(path))
    .sort();
}

export function checkWorkflowAuth(
  workflows = WORKFLOWS,
  identity = readIdentity(),
  npmrcPath = '.npmrc',
  workflowDirectory = null
) {
  const problems = checkRegistryDelivery(workflows, npmrcPath);
  const repository = identity.repository.split('/').slice(-2).join('/');

  const unlisted = workflowDirectory
    ? unlistedWorkflows(workflows, workflowDirectory)
    : [];

  for (const workflow of unlisted) {
    problems.push(
      `${workflow} is not in WORKFLOWS, so no rule in this gate is applied to it`
    );
  }

  for (const workflow of workflows) {
    const text = readFileSync(workflow, 'utf8');
    const parsed = workflowSteps(text);

    if (parsed.errors.length > 0) {
      problems.push(
        `${workflow} is not valid YAML, so workflow authentication cannot be checked: ${parsed.errors.join('; ')}`
      );
      continue;
    }

    const yaml = withoutComments(text);

    for (const container of containerCredentials(text)) {
      const location = container.line === null ? workflow : `${workflow}:${container.line}`;
      if (container.unreadable !== undefined) {
        problems.push(
          `${location}: cannot read this job's container (${container.unreadable}), so its credentials go unchecked`
        );
        continue;
      }
      if (!container.image) {
        problems.push(`${location}: container has no image`);
      }
      if (!container.username || !/^\$\{\{[^}]+\}\}$/.test(container.username)) {
        problems.push(`${location}: container credentials need an expression username`);
      }
      if (container.password !== '${{ secrets.PACKAGE_TOKEN }}') {
        problems.push(`${location}: container credentials need password secret PACKAGE_TOKEN`);
      }
    }

    if (/NODE_AUTH_TOKEN:[ \t]*(?:''|""|$)/m.test(yaml)) {
      problems.push(`${workflow} still permits anonymous registry access`);
    }

    for (const target of credentialTargets(yaml)) {
      if (target.value === identity[target.kind]) continue;

      problems.push(
        `${workflow}:${yaml.slice(0, target.index).split('\n').length}: spends its credential on ${target.kind} ${target.value}, but this repo is ${identity[target.kind]}`
      );
    }

    let checked = 0;

    for (const step of parsed.steps) {
      const checkout = checkoutRepository(step.body);
      const checkoutLine = checkout
        ? checkout.value !== undefined
          ? step.repositoryLine ?? step.line + checkout.line - 1
          : step.withLine ?? step.line + checkout.line - 1
        : 0;

      if (checkout?.unreadable !== undefined) {
        problems.push(
          `${workflow}:${checkoutLine}: cannot read this checkout's with: inputs (${checkout.unreadable}), so a repository: input here goes unchecked`
        );
      } else if (checkout && checkout.value !== repository) {
        problems.push(
          `${workflow}:${checkoutLine}: checks out ${checkout.value}, but this repo is ${repository} - its token is valid there, so nothing fails`
        );
      }

      const required = requirementsFor(step.body);
      if (required.length === 0) continue;

      checked += 1;
      for (const requirement of required) {
        if (requirement.problem) {
          problems.push(`${workflow}:${step.line}: ${requirement.problem(requirement.client)}`);
          continue;
        }
        if (!requirement.pattern.test(withoutBlockScalarComments(step.body))) {
          problems.push(
            `${workflow}:${step.line}: ${requirement.what} - the step needs its own \`${requirement.literal}\``
          );
        }
      }
    }

    if (checked === 0) {
      problems.push(
        `${workflow} has no checkout or registry step left; drop it from WORKFLOWS rather than leaving a file nobody checks`
      );
    }
  }

  return problems;
}

/**
 * What a passing run says it covered.
 *
 * The authentication line was the only one, and it counts steps - so a green
 * run said nothing at all about the job-level container walk #361 added, and
 * three containers and zero containers printed the same sentence (#369).
 * Returned rather than printed so a test can hold the count.
 */
export function summary(workflows = WORKFLOWS, read = readFileSync) {
  const authenticated = workflows.flatMap((workflow) =>
    workflowSteps(read(workflow, 'utf8')).steps.filter(
      (step) => requirementsFor(step.body).length > 0
    )
  ).length;
  const containers = workflows.flatMap((workflow) =>
    containerCredentials(read(workflow, 'utf8'))
  ).length;

  return [
    `Forgejo workflow authentication: ${authenticated} checkout and registry step(s) across ${workflows.length} workflows carry their own token.`,
    `Forgejo workflow containers: ${containers} of ${containers} job container(s) across ${workflows.length} workflows carry an expression username and PACKAGE_TOKEN.`,
  ];
}

export function isDirectRun(argv = process.argv) {
  return argv[1]?.endsWith('check-forgejo-workflow-auth.mjs') ?? false;
}

if (isDirectRun()) {
  const problems = checkWorkflowAuth(
    WORKFLOWS,
    readIdentity(),
    '.npmrc',
    WORKFLOW_DIRECTORY
  );

  if (problems.length > 0) {
    console.error(problems.join('\n'));
    console.error(`\n${problems.length} unauthenticated Forgejo step(s).`);
    process.exit(1);
  }

  for (const line of summary()) console.log(line);
}

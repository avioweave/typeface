import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, chmodSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

/**
 * #366. `Deploy Font Showcase / push_showcase` failed on `develop` four times
 * between 2026-09-09T19:01Z and 2026-09-10T02:50Z, and each run's whole account
 * of itself was one line:
 *
 *   kognabo@165.245.160.135: Permission denied (publickey,gssapi-keyex,gssapi-with-mic).
 *
 * That line is true of a wrong secret, a wrong account and a revoked key alike,
 * so it cannot start a repair. `kognabo/charts`' deploy runs ssh verbosely and
 * its successful run named both halves — `Server accepts key: ED25519 SHA256:...`
 * and `Remote: /home/regaldra/.ssh/authorized_keys:5` — which is how the account
 * was identified as the variable rather than the key.
 *
 * Two properties, and neither can be held by reading the YAML for a substring:
 * the shipped `Install SSH key` script prints the offered key's *fingerprint*
 * and never a line of the key, and the shipped `Prepare remote directory` script
 * actually passes `-v` to `ssh`. So both scripts are extracted out of
 * `deploy.yml` and run in bash — the second against a stub `ssh` on PATH that
 * records its argv. A test written against a copy of either script would pass
 * while the shipped one stayed silent.
 */

const WORKFLOW = '.forgejo/workflows/deploy.yml';

/** The literal `run: |` body of the named step, dedented, out of the shipped workflow. */
function stepScript(name) {
  const lines = readFileSync(WORKFLOW, 'utf8').split('\n');
  const start = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  assert.ok(start >= 0, `no step named ${name} in ${WORKFLOW}`);
  const runAt = lines.findIndex((l, i) => i > start && l.trim() === 'run: |');
  assert.ok(runAt > start, `step ${name} has no block run:`);
  const indent = lines[runAt].length - lines[runAt].trimStart().length + 2;
  const body = [];
  for (let i = runAt + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') {
      body.push('');
      continue;
    }
    if (line.length - line.trimStart().length < indent) break;
    body.push(line.slice(indent));
  }
  return body.join('\n');
}

function runBash(script, { env, cwd }) {
  return spawnSync('bash', ['-c', script], {
    env: { ...process.env, ...env },
    cwd,
    encoding: 'utf8',
  });
}

/** A throwaway ed25519 pair, and the fingerprint ssh-keygen reports for it. */
function throwawayKey(dir) {
  const path = join(dir, 'id_ed25519');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'test', '-f', path]);
  const fingerprint = execFileSync('ssh-keygen', ['-lf', path], { encoding: 'utf8' })
    .trim()
    .split(/\s+/)[1];
  return { path, pem: readFileSync(path, 'utf8'), fingerprint };
}

test('the deploy host has an ssh-keygen to check the key with', () => {
  const probe = spawnSync('ssh-keygen', ['-?'], { encoding: 'utf8' });
  assert.notEqual(
    probe.error?.code,
    'ENOENT',
    'ssh-keygen is missing; the runner image is expected to ship openssh-client'
  );
});

test('Install SSH key prints the offered key fingerprint', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'font-366-'));
  const key = throwawayKey(dir);
  const home = mkdtempSync(join(tmpdir(), 'font-366-home-'));

  const result = runBash(stepScript('Install SSH key'), {
    env: {
      HOME: home,
      DEPLOY_SSH_PRIVATE_KEY: key.pem.trimEnd(),
      DEPLOY_KNOWN_HOSTS: 'example.invalid ssh-ed25519 AAAA',
      DEPLOY_USER: 'deployer',
      DEPLOY_HOST: 'example.invalid',
    },
    cwd: dir,
  });

  assert.equal(result.status, 0, result.stderr);
  const out = result.stdout;
  assert.match(
    out,
    new RegExp(key.fingerprint.replace(/[+/]/g, '\\$&')),
    `the step did not print the fingerprint of the key it installed:\n${out}`
  );
  assert.match(out, /deployer@example\.invalid/, 'the step did not name the account it deploys as');
  t.diagnostic(out.trim());
});

test('Install SSH key never prints the key itself', () => {
  const dir = mkdtempSync(join(tmpdir(), 'font-366-'));
  const key = throwawayKey(dir);
  const home = mkdtempSync(join(tmpdir(), 'font-366-home-'));

  const result = runBash(stepScript('Install SSH key'), {
    env: {
      HOME: home,
      DEPLOY_SSH_PRIVATE_KEY: key.pem.trimEnd(),
      DEPLOY_KNOWN_HOSTS: 'example.invalid ssh-ed25519 AAAA',
      DEPLOY_USER: 'deployer',
      DEPLOY_HOST: 'example.invalid',
    },
    cwd: dir,
  });

  const printed = result.stdout + result.stderr;
  const secretLines = key.pem
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 16 && !l.startsWith('-----'));
  assert.ok(secretLines.length > 0, 'the throwaway key has no body lines to check against');
  for (const line of secretLines) {
    assert.ok(!printed.includes(line), 'a line of the private key reached the log');
  }
});

test('Install SSH key fails by name when the secret is not a private key', () => {
  const dir = mkdtempSync(join(tmpdir(), 'font-366-'));
  const home = mkdtempSync(join(tmpdir(), 'font-366-home-'));

  const result = runBash(stepScript('Install SSH key'), {
    env: {
      HOME: home,
      DEPLOY_SSH_PRIVATE_KEY: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5 not-a-private-key',
      DEPLOY_KNOWN_HOSTS: 'example.invalid ssh-ed25519 AAAA',
      DEPLOY_USER: 'deployer',
      DEPLOY_HOST: 'example.invalid',
    },
    cwd: dir,
  });

  assert.equal(result.status, 1, 'a public key in the private-key secret was accepted');
  assert.match(result.stdout + result.stderr, /does not parse as a private key/);
});

test('Prepare remote directory passes -v to ssh', () => {
  const dir = mkdtempSync(join(tmpdir(), 'font-366-'));
  const home = mkdtempSync(join(tmpdir(), 'font-366-home-'));
  const bin = mkdtempSync(join(tmpdir(), 'font-366-bin-'));
  const argvLog = join(dir, 'argv');

  const stub = join(bin, 'ssh');
  writeFileSync(stub, `#!/bin/sh\nprintf '%s\\n' "$@" > ${argvLog}\nexit 0\n`);
  chmodSync(stub, 0o755);

  const result = runBash(stepScript('Prepare remote directory'), {
    env: {
      HOME: home,
      PATH: `${bin}:${process.env.PATH}`,
      DEPLOY_USER: 'deployer',
      DEPLOY_HOST: 'example.invalid',
      DEPLOY_PATH: '/srv/showcase',
    },
    cwd: dir,
  });

  assert.equal(result.status, 0, result.stderr);
  const argv = readFileSync(argvLog, 'utf8').split('\n').filter(Boolean);
  assert.ok(
    argv.includes('-v'),
    `ssh was invoked without -v, so a refusal will name no key:\n${argv.join(' ')}`
  );
  assert.ok(argv.includes('deployer@example.invalid'), 'ssh was not pointed at the deploy account');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';

/**
 * #314. `develop` `c4b9f3a` went red on `Deploy Font Showcase / push_showcase`
 * with two lines of log — `✅ Root page: 200` and `exitcode '28'` ten seconds
 * later. The site was deployed and correct; one connection did not open.
 *
 * Two properties are under test, and neither can be checked by reading the
 * YAML: the step retries a transport failure, and a probe that still fails
 * lets the remaining probes run so the summary names what broke. So this
 * extracts the step's own script out of `deploy.yml` and runs it in bash
 * against a server built to fail on demand. Anything that tested a copy of
 * the script would pass while the shipped one aborts.
 */

const WORKFLOW = '.forgejo/workflows/deploy.yml';
const STEP = 'Smoke-test deployed site';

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
    if (line.trim() === '') { body.push(''); continue; }
    if (line.length - line.trimStart().length < indent) break;
    body.push(line.slice(indent));
  }
  return body.join('\n');
}

const script = stepScript(STEP);

test('the extracted script is the shipped one', () => {
  // Binds this test to the file rather than to a copy of it: if the block
  // scanner ever picks up the wrong lines, these markers go missing and every
  // assertion below stops meaning anything.
  for (const marker of [
    'set -euo pipefail',
    'check_status "Root page"',
    'Post-deploy smoke test passed.',
  ]) {
    assert.ok(script.includes(marker), `extracted script is missing: ${marker}`);
  }
  assert.ok(!script.includes('  - name:'), 'extraction ran past the end of the step');
});

/**
 * `deep_fail` responses have their socket destroyed mid-request, which is a
 * transport failure to curl (exit 52/56) and instant — a real ten-second
 * connect stall is the same class and would make this test take minutes.
 */
function serve({ deepFailures }) {
  let deepSeen = 0;
  const server = createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/deep') {
      deepSeen += 1;
      if (deepSeen <= deepFailures) { req.socket.destroy(); return; }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!DOCTYPE html><html><body>deep</body></html>');
      return;
    }
    if (path === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!DOCTYPE html><html><head><link rel="stylesheet" href="/assets/x.css"></head></html>');
      return;
    }
    if (path === '/assets/x.css') {
      res.writeHead(200, { 'content-type': 'text/css' });
      res.end('@font-face{src:url(/assets/f.woff2) format("woff2")}');
      return;
    }
    if (path === '/assets/f.woff2') {
      res.writeHead(200, { 'content-type': 'font/woff2' });
      res.end('wOF2');
      return;
    }
    res.writeHead(404, { 'content-type': 'text/html' });
    res.end('not found');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      server,
      url: `http://127.0.0.1:${server.address().port}`,
      deepSeen: () => deepSeen,
    }));
  });
}

/**
 * Asynchronous on purpose. `spawnSync` blocks this process's event loop, so
 * the server above never answers and every probe times out — the test would
 * fail for a reason that has nothing to do with the step.
 */
function runScript(url, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'smoke-'));
  writeFileSync(join(dir, 'showcase-routes.json'), JSON.stringify({ routes: [{ path: 'deep' }] }));
  const file = join(dir, 'step.sh');
  writeFileSync(file, script);
  const child = spawn('bash', [file], {
    cwd: dir,
    env: {
      ...process.env, DEPLOY_URL: url, SMOKE_ATTEMPTS: '3', SMOKE_BACKOFF: '0', ...env,
    },
  });
  let out = '';
  child.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
  child.stderr.setEncoding('utf8').on('data', (d) => { out += d; });
  return new Promise((resolve) => {
    child.on('close', (status) => resolve({ status, out }));
  });
}

test('a transport failure that clears on retry does not fail the step', async () => {
  const s = await serve({ deepFailures: 2 });
  try {
    const { status, out } = await runScript(s.url);
    assert.equal(status, 0, `expected the step to pass, got ${status}:\n${out}`);
    assert.match(out, /Post-deploy smoke test passed\./);
    assert.match(out, /↻ attempt 1\/3 failed/);
    // Two probes read the deep route, and each one paid its own retries.
    assert.ok(s.deepSeen() > 2, `deep route was requested ${s.deepSeen()} times, so nothing retried`);
  } finally { s.server.close(); }
});

test('a probe that stays unreachable still lets the rest run', async () => {
  const s = await serve({ deepFailures: Infinity });
  try {
    const { status, out } = await runScript(s.url);
    assert.equal(status, 1, `expected exit 1, got ${status}:\n${out}`);
    // The regression: `set -e` aborted on the first failed curl, so everything
    // from here down never printed and the log named nothing.
    assert.match(out, /no response after 3 attempts/);
    assert.match(out, /Missing font path \(expect 404\): 404/);
    assert.match(out, /Unmatched path \(expect 404\): 404/);
    assert.match(out, /Font content-type is font\/woff2/);
    assert.match(out, /Post-deploy smoke test failed\./);
  } finally { s.server.close(); }
});

test('the retry budget bounds the step against its own cap', async () => {
  // `timeout-minutes: 2` is the ceiling. Retrying nine probes three times each
  // without a shared budget puts the worst case past it, and a step killed by
  // its cap prints nothing — which is the failure mode #314 is about, arrived
  // at from the other direction.
  const s = await serve({ deepFailures: Infinity });
  try {
    const { status, out } = await runScript(s.url, { SMOKE_RETRY_BUDGET: '0', SMOKE_BACKOFF: '2' });
    assert.equal(status, 1, `expected exit 1, got ${status}:\n${out}`);
    assert.match(out, /retry budget spent/);
    assert.doesNotMatch(out, /retrying in 2s/);
    assert.match(out, /Post-deploy smoke test failed\./);
  } finally { s.server.close(); }
});

test('a deployed site that is genuinely wrong still fails', async () => {
  const s = await serve({ deepFailures: 0 });
  const bad = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!DOCTYPE html><html><body>everything is 200</body></html>');
  });
  await new Promise((r) => bad.listen(0, '127.0.0.1', r));
  try {
    const { status, out } = await runScript(`http://127.0.0.1:${bad.address().port}`);
    assert.equal(status, 1, `a site answering 200 to every path must fail:\n${out}`);
    assert.match(out, /Missing font path \(expect 404\): expected 404, got 200/);
  } finally { bad.close(); s.server.close(); }
});

test('a healthy site passes with no retries', async () => {
  const s = await serve({ deepFailures: 0 });
  try {
    const { status, out } = await runScript(s.url);
    assert.equal(status, 0, `expected the step to pass, got ${status}:\n${out}`);
    assert.doesNotMatch(out, /↻ attempt/);
    assert.match(out, /Post-deploy smoke test passed\./);
  } finally { s.server.close(); }
});

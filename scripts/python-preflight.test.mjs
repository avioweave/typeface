import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const DEPENDENCIES = 'scripts/python/check-dependencies.py';
const CAIRO = 'scripts/python/check-cairo-runtime.py';

function run(script, setup) {
  return spawnSync('python3', ['-c', `${setup}\nimport runpy\nrunpy.run_path(${JSON.stringify(script)})`], {
    encoding: 'utf8',
  });
}

test('dependency preflight accepts both logo-rendering packages', () => {
  const result = run(
    DEPENDENCIES,
    "import importlib.util\nimportlib.util.find_spec = lambda name: object()"
  );

  assert.equal(result.status, 0, result.stderr);
});

test('dependency preflight names every missing package and its install command', () => {
  const result = run(
    DEPENDENCIES,
    "import importlib.util\nimportlib.util.find_spec = lambda name: None"
  );

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing Python dependencies for logo rendering/);
  assert.match(result.stderr, /- cairosvg: install with 'python3 -m pip install -r scripts\/python\/requirements-logo\.txt'/);
  assert.match(result.stderr, /- Pillow: install with 'python3 -m pip install -r scripts\/python\/requirements-logo\.txt'/);
});

test('Cairo runtime preflight accepts an importable CairoSVG module', () => {
  const result = run(CAIRO, "import sys, types\nsys.modules['cairosvg'] = types.ModuleType('cairosvg')");

  assert.equal(result.status, 0, result.stderr);
});

test('Cairo runtime preflight says how to install missing Python packages', () => {
  const result = run(
    CAIRO,
    "import builtins\nreal_import = builtins.__import__\ndef fake_import(name, *args, **kwargs):\n    if name == 'cairosvg': raise ImportError('missing')\n    return real_import(name, *args, **kwargs)\nbuiltins.__import__ = fake_import"
  );

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing Python dependencies for logo rendering/);
  assert.match(result.stderr, /python3 -m pip install -r scripts\/python\/requirements-logo\.txt/);
});

test('Cairo runtime preflight separates a missing native runtime from a missing package', () => {
  const result = run(
    CAIRO,
    "import builtins\nreal_import = builtins.__import__\ndef fake_import(name, *args, **kwargs):\n    if name == 'cairosvg': raise OSError('libcairo.so: cannot open shared object file')\n    return real_import(name, *args, **kwargs)\nbuiltins.__import__ = fake_import"
  );

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing native Cairo runtime for CairoSVG/);
  assert.match(result.stderr, /brew install cairo libffi/);
  assert.match(result.stderr, /Original error:\nlibcairo\.so/);
});

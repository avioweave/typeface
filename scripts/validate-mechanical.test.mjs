import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(__dirname, 'python', 'validate-mechanical.py');

// The proof-sheet stage failed on every CI run from 2026-08-22 to 2026-09-05
// with "'NoneType' object has no attribute '__dict__'": _load_module never put
// the module in sys.modules, and @dataclass resolves annotations through
// sys.modules[cls.__module__]. The error was swallowed into an advisory report
// line inside a continue-on-error job (#318), so nothing ever went red. Load
// each module for real here, in the blocking `npm test` job.
describe('validate-mechanical module loading', () => {
  const MODULES = [
    ['proof_sheet', 'proof-sheet.py'],
    ['ocr_readability_test', 'ocr-readability-test.py'],
    ['rasterization_test', 'rasterization-test.py'],
  ];

  for (const [name, filename] of MODULES) {
    it(`_load_module imports ${filename}`, () => {
      const driver = `
import importlib.util, sys
spec = importlib.util.spec_from_file_location('validate_mechanical', sys.argv[1])
vm = importlib.util.module_from_spec(spec)
sys.modules['validate_mechanical'] = vm
spec.loader.exec_module(vm)
mod = vm._load_module(sys.argv[2], sys.argv[3])
print(mod.__name__)
`;
      const out = execFileSync('python3', ['-c', driver, SCRIPT, name, filename], {
        encoding: 'utf-8',
        timeout: 120_000,
      });
      assert.equal(out.trim(), name);
    });
  }

  // A raising proof sheet printed "[FAIL] <font>: <error>" and exited 0: the
  // failure tally read report['rasterization'] and report['ocr'] and nothing
  // read report['proofs']. That silence is why #321 ran 14 days unnoticed, so
  // it is worth a test of its own and not just the loader fix (#323).
  it('a raising proof sheet fails the run', () => {
    const driver = `
import importlib.util, sys
spec = importlib.util.spec_from_file_location('vm', sys.argv[1])
vm = importlib.util.module_from_spec(spec); sys.modules['vm'] = vm
spec.loader.exec_module(vm)

# Force rasterization clean so nothing but the proof sheet can set the code.
vm.run_rasterization_checks = lambda font_path, label: {
    'font': font_path.name, 'label': label,
    'pairs_tested': 112, 'pairs_passed': 112, 'pairs_excluded': 0,
    'derived_tested': 3, 'derived_passed': 3, 'derived_excluded': 13,
    'empty_glyphs': 0, 'details': {},
}
def boom(font_path, out_path):
    raise AttributeError("'NoneType' object has no attribute '__dict__'")
vm.generate_proof = boom

sys.argv = ['validate-mechanical.py', '--skip-ocr']
try:
    vm.main()
    code = 0
except SystemExit as e:
    code = e.code or 0
print(code)
`;
    const out = execFileSync('python3', ['-c', driver, SCRIPT], {
      encoding: 'utf-8',
      timeout: 300_000,
      cwd: resolve(__dirname, '..'),
    });
    assert.equal(out.trim().split('\n').pop(), '1', 'a proof-sheet error must exit non-zero');
  });

  // run_rasterization_checks used to tally confusable_pairs itself, so a grid
  // the control rejects was reported as a font defect or a font pass. Score
  // through rasterization-test.py's own score_pairs instead (#323). The stub
  // below replaces run_tests only — score_pairs stays the real one, or this
  // would be asserting against itself.
  it('run_rasterization_checks scores through score_pairs', () => {
    const driver = `
import importlib.util, sys, json
spec = importlib.util.spec_from_file_location('vm', sys.argv[1])
vm = importlib.util.module_from_spec(spec); sys.modules['vm'] = vm
spec.loader.exec_module(vm)

FAKE = {
    'confusable_pairs': [
        {'pair': 'a', 'size': 16, 'scale': 1, 'pass': True,  'metric_reliable': True},
        {'pair': 'b', 'size': 16, 'scale': 1, 'pass': False, 'metric_reliable': True},
        {'pair': 'c', 'size': 3,  'scale': 1, 'pass': True,  'metric_reliable': False},
        {'pair': 'd', 'size': 3,  'scale': 1, 'pass': False, 'metric_reliable': False},
    ],
    'derived_pairs': [
        {'pair': 'e', 'size': 24, 'scale': 2, 'pass': True,  'measurable': True},
        {'pair': 'f', 'size': 24, 'scale': 2, 'pass': False, 'measurable': True},
        {'pair': 'g', 'size': 10, 'scale': 1, 'measurable': False, 'reason': 'too coarse'},
    ],
    'empty_glyphs': [],
    'rendered_samples': [],
    'metric_control': [
        {'size': 16, 'scale': 1, 'reliable': True, 'failures': []},
        {'size': 3, 'scale': 1, 'reliable': False, 'failures': ['no']},
    ],
}

real_load = vm._load_module
def load(name, filename):
    mod = real_load(name, filename)
    if name == 'rasterization_test':
        mod.run_tests = lambda *a, **k: FAKE
    return mod
vm._load_module = load

from pathlib import Path
out = vm.run_rasterization_checks(Path('Kognabo-Regular.ttf'), 'regular')
print(json.dumps({k: out[k] for k in (
    'pairs_tested', 'pairs_passed', 'pairs_excluded',
    'derived_tested', 'derived_passed', 'derived_excluded',
)}))
`;
    const out = execFileSync('python3', ['-c', driver, SCRIPT], {
      encoding: 'utf-8',
      timeout: 120_000,
      cwd: resolve(__dirname, '..'),
    });
    const got = JSON.parse(out.trim().split('\n').pop());
    assert.deepEqual(
      got,
      {
        pairs_tested: 2,
        pairs_passed: 1,
        pairs_excluded: 2,
        derived_tested: 2,
        derived_passed: 1,
        derived_excluded: 1,
      },
      'the two pairs on the rejected grid must be excluded, not counted as a pass or a failure',
    );
  });

  // The derived-pair column has to reach the exit code, not just the printout.
  // A `$` that is not an S is exactly the defect this run is advisory about, so
  // a clean rasterization tally next to a failed derived pair must still be red.
  it('a failed derived pair fails the run', () => {
    const driver = `
import importlib.util, sys
spec = importlib.util.spec_from_file_location('vm', sys.argv[1])
vm = importlib.util.module_from_spec(spec); sys.modules['vm'] = vm
spec.loader.exec_module(vm)

vm.run_rasterization_checks = lambda font_path, label: {
    'font': font_path.name, 'label': label,
    'pairs_tested': 112, 'pairs_passed': 112, 'pairs_excluded': 0,
    'derived_tested': 3, 'derived_passed': 2, 'derived_excluded': 13,
    'empty_glyphs': 0, 'details': {},
}
vm.generate_proof = lambda font_path, out_path: None

sys.argv = ['validate-mechanical.py', '--skip-ocr']
try:
    vm.main()
    code = 0
except SystemExit as e:
    code = e.code or 0
print(code)
`;
    const out = execFileSync('python3', ['-c', driver, SCRIPT], {
      encoding: 'utf-8',
      timeout: 300_000,
      cwd: resolve(__dirname, '..'),
    });
    assert.equal(out.trim().split('\n').pop(), '1', 'a failed derived pair must exit non-zero');
  });

  it('registers the module before executing it', () => {
    const source = readFileSync(SCRIPT, 'utf-8');
    const body = source.slice(source.indexOf('def _load_module'));
    const register = body.indexOf('sys.modules[name] = mod');
    const exec = body.indexOf('spec.loader.exec_module(mod)');
    assert.ok(register !== -1, '_load_module must register the module in sys.modules');
    assert.ok(register < exec, 'registration must precede exec_module');
  });
});

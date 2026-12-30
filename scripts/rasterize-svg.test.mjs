import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const ROOT = resolve(import.meta.dirname, "..");
const SCRIPT = join(ROOT, "scripts", "python", "rasterize-svg.py");
const FIXTURE = join(ROOT, "scripts", "fixtures", "image-helpers", "mark.svg");

function cairoAvailable() {
  try {
    execFileSync("python3", ["-c", "import cairosvg"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function pngDimensions(path) {
  const data = readFileSync(path);
  assert.deepEqual(data.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return [data.readUInt32BE(16), data.readUInt32BE(20)];
}

function runWithCairoStub(args) {
  const driver = [
    "import runpy, sys, types",
    "sys.modules['cairosvg'] = types.SimpleNamespace(svg2png=lambda **kwargs: None)",
    "script = sys.argv[1]",
    "sys.argv = [script, *sys.argv[2:]]",
    "runpy.run_path(script, run_name='__main__')",
  ].join(";");
  return spawnSync("python3", ["-c", driver, SCRIPT, ...args], {
    encoding: "utf8",
  });
}

test(
  "rasterize-svg creates parent directories and renders the requested dimensions",
  { skip: !cairoAvailable() && "CairoSVG not installed" },
  () => {
    const directory = mkdtempSync(join(tmpdir(), "font-rasterize-svg-"));
    const output = join(directory, "nested", "render.png");

    execFileSync("python3", [SCRIPT, FIXTURE, output, "37", "19"], {
      stdio: "pipe",
    });

    assert.equal(existsSync(output), true);
    assert.deepEqual(pngDimensions(output), [37, 19]);
  },
);

test("rasterize-svg rejects missing and non-integer dimensions without writing an image", () => {
  const directory = mkdtempSync(join(tmpdir(), "font-rasterize-svg-"));
  const output = join(directory, "invalid.png");
  const missing = runWithCairoStub([]);
  const invalid = runWithCairoStub([FIXTURE, output, "wide", "19"]);

  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Usage: rasterize-svg\.py/);
  assert.notEqual(invalid.status, 0);
  assert.match(
    invalid.stderr,
    /invalid literal for int\(\) with base 10: 'wide'/,
  );
  assert.equal(existsSync(output), false);
});

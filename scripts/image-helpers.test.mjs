import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

const root = resolve(import.meta.dirname, "..");
const fixtures = join(root, "scripts/fixtures/image-helpers");
const python = join(root, "scripts/python");

function run(script, args) {
  execFileSync("python3", [join(python, script), ...args], {
    cwd: root,
    stdio: "pipe",
  });
}

function inspectImage(path) {
  const code = [
    "import json, sys",
    "from PIL import Image",
    'image = Image.open(sys.argv[1]).convert("RGBA")',
    'print(json.dumps({"size": image.size, "corner": image.getpixel((0, 0)), "center": image.getpixel((image.width // 2, image.height // 2)), "left": image.getpixel((image.width // 6, image.height // 2))}))',
  ].join(";");
  return JSON.parse(
    execFileSync("python3", ["-c", code, path], { encoding: "utf8" }),
  );
}

test("resize-image creates the requested dimensions and preserves pixels", () => {
  const directory = mkdtempSync(join(tmpdir(), "font-image-helpers-"));
  const output = join(directory, "nested", "resized.png");
  run("resize-image.py", [join(fixtures, "source.png"), output, "3", "5"]);

  const result = inspectImage(output);
  assert.deepEqual(result.size, [3, 5]);
  assert.deepEqual(result.corner, [12, 34, 56, 255]);
});

test("resize-image preserves pixels when the requested size is unchanged", () => {
  const directory = mkdtempSync(join(tmpdir(), "font-image-helpers-"));
  const output = join(directory, "same-size.png");
  run("resize-image.py", [join(fixtures, "source.png"), output, "4", "2"]);

  assert.deepEqual(inspectImage(output), {
    size: [4, 2],
    corner: [12, 34, 56, 255],
    center: [12, 34, 56, 255],
    left: [12, 34, 56, 255],
  });
});

test("resize-image rejects invalid dimensions without writing output", () => {
  const directory = mkdtempSync(join(tmpdir(), "font-image-helpers-"));
  const source = join(fixtures, "source.png");
  const nonInteger = join(directory, "non-integer.png");
  const nonPositive = join(directory, "non-positive.png");

  assert.throws(
    () => run("resize-image.py", [source, nonInteger, "wide", "2"]),
    /Image dimensions must be integers/,
  );
  assert.throws(
    () => run("resize-image.py", [source, nonPositive, "0", "2"]),
    /Image dimensions must be positive integers/,
  );
  assert.equal(existsSync(nonInteger), false);
  assert.equal(existsSync(nonPositive), false);
});

test("normalize-and-mask resizes, paints dots, and applies a circular alpha mask", () => {
  const directory = mkdtempSync(join(tmpdir(), "font-image-helpers-"));
  const source = join(directory, "normalized.png");
  const masked = join(directory, "masked.png");
  cpSync(join(fixtures, "source.png"), source);
  run("normalize-and-mask.py", [source, masked, "1024", "12"]);

  const normalized = inspectImage(source);
  const result = inspectImage(masked);
  assert.deepEqual(normalized.size, [12, 12]);
  assert.deepEqual(result.size, [12, 12]);
  assert.ok(result.corner[3] < 10);
  assert.equal(result.center[3], 255);
  assert.notDeepEqual(normalized.left, [12, 34, 56, 255]);
});

function hasCairoRuntime() {
  try {
    execFileSync(
      "python3",
      [
        "-c",
        'import cairosvg; cairosvg.svg2png(bytestring=b"<svg xmlns=\\"http://www.w3.org/2000/svg\\" />")',
      ],
      { stdio: "ignore" },
    );
    return true;
  } catch {
    return false;
  }
}

test(
  "render-favicons writes an ICO and an apple touch icon at their contract sizes",
  { skip: !hasCairoRuntime() },
  () => {
    const directory = mkdtempSync(join(tmpdir(), "font-image-helpers-"));
    const ico = join(directory, "icons", "favicon.ico");
    const apple = join(directory, "icons", "apple-touch-icon.png");
    run("render-favicons.py", [join(fixtures, "mark.svg"), ico, apple]);

    const icoResult = inspectImage(ico);
    const appleResult = inspectImage(apple);
    assert.deepEqual(icoResult.size, [48, 48]);
    assert.deepEqual(appleResult.size, [180, 180]);
    assert.ok(
      readFileSync(ico)
        .subarray(0, 4)
        .equals(Buffer.from([0, 0, 1, 0])),
    );
  },
);

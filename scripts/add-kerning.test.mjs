import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ADD_KERNING_SCRIPT = resolve(__dirname, 'python', 'add-kerning.py');
const INSPECT_SCRIPT = resolve(__dirname, 'python', 'inspect-kerning.py');
const FONTS_DIR = resolve(__dirname, '..', 'fonts');
const FONT = resolve(FONTS_DIR, 'Kognabo-Regular.ttf');
const ALL_FONTS = ['Kognabo-Regular.ttf', 'Kognabo-Bold.ttf', 'Kognabo-Italic.ttf', 'Kognabo-BoldItalic.ttf'];

// Minimum number of distinct (glyph1, glyph2) kern pairs the class-based
// kern feature should produce. Grows as more pairings are added; should
// never regress to zero (i.e. GSUB/GPOS wiped out or feature dropped).
const MINIMUM_KERN_PAIRS = 40;

function inspectKerning(fontPath) {
  const output = execFileSync('python3', [INSPECT_SCRIPT, fontPath], { encoding: 'utf-8' });
  return JSON.parse(output.trim());
}

describe('kern (GPOS) feature', () => {
  it('add-kerning.py script exists', () => {
    assert.ok(existsSync(ADD_KERNING_SCRIPT), 'add-kerning.py must exist');
  });

  it('inspect-kerning.py script exists', () => {
    assert.ok(existsSync(INSPECT_SCRIPT), 'inspect-kerning.py must exist');
  });

  it('font file exists', () => {
    assert.ok(existsSync(FONT), 'Kognabo-Regular.ttf must exist');
  });

  it('pins static-font timestamps to the Unix epoch in OpenType time', () => {
    for (const fontFile of ALL_FONTS) {
      const output = execFileSync(
        'python3',
        ['-c', 'import json, sys; from fontTools.ttLib import TTFont; head = TTFont(sys.argv[1])["head"]; print(json.dumps([head.created, head.modified]))', resolve(FONTS_DIR, fontFile)],
        { encoding: 'utf-8' },
      );
      assert.deepEqual(JSON.parse(output), [2_082_844_800, 2_082_844_800], `${fontFile} timestamps`);
    }
  });

  for (const fontFile of ALL_FONTS) {
    it(`${fontFile} has a GPOS table with an advertised kern feature and a healthy pair count`, () => {
      const fontPath = resolve(FONTS_DIR, fontFile);
      assert.ok(existsSync(fontPath), `${fontFile} must exist`);
      const info = inspectKerning(fontPath);
      assert.equal(info.hasGpos, true, `${fontFile} must have a GPOS table`);
      assert.ok(info.kernFeatureTags.includes('kern'), `${fontFile} GPOS must advertise the kern feature`);
      assert.ok(
        info.pairCount >= MINIMUM_KERN_PAIRS,
        `${fontFile}: expected at least ${MINIMUM_KERN_PAIRS} kern pairs, found ${info.pairCount}`
      );
    });
  }

  it('adding kerning preserves existing GSUB features (pnum/tnum) while adding GPOS kern', () => {
    const workDir = mkdtempSync(join(tmpdir(), 'kern-test-'));
    const workingCopy = join(workDir, 'Kognabo-Regular.ttf');
    copyFileSync(FONT, workingCopy);

    execFileSync('python3', [ADD_KERNING_SCRIPT, workingCopy], { stdio: 'pipe' });

    const gsubTags = JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          [
            'import sys, json',
            'from fontTools.ttLib import TTFont',
            'font = TTFont(sys.argv[1])',
            'tags = sorted({fr.FeatureTag for fr in font["GSUB"].table.FeatureList.FeatureRecord}) if "GSUB" in font else []',
            'print(json.dumps(tags))',
          ].join('\n'),
          workingCopy,
        ],
        { encoding: 'utf-8' }
      ).trim()
    );

    assert.deepEqual(gsubTags, ['frac', 'liga', 'lnum', 'ordn', 'pnum', 'tnum', 'zero'], 'GSUB features must survive kerning');

    const info = inspectKerning(workingCopy);
    assert.equal(info.hasGpos, true);
    assert.ok(info.kernFeatureTags.includes('kern'));
    assert.ok(info.pairCount >= MINIMUM_KERN_PAIRS);
  });
});

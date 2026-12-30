import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { concepts, specimenSections, uiSizes, createSpecimensHtml } from './generate-specimens.mjs';

describe('generate-specimens', () => {
  it('discovers concept fonts', () => {
    assert.ok(concepts.length >= 1, 'should find at least one concept font');
    for (const c of concepts) {
      assert.ok(c.id, 'each concept has an id');
      assert.ok(c.fontFamily, 'each concept has a fontFamily');
      assert.ok(c.base64.length > 100, 'each concept has base64 font data');
    }
  });

  it('defines required specimen sections', () => {
    const titles = specimenSections.map((s) => s.title);
    assert.ok(titles.includes('Uppercase'));
    assert.ok(titles.includes('Lowercase'));
    assert.ok(titles.includes('Digits'));
    assert.ok(titles.includes('Common punctuation'));
    assert.ok(titles.includes('Game UI strings'));
    assert.ok(titles.includes('Ambiguous glyphs'));
    assert.ok(titles.includes('Body text'));
  });

  it('includes required game UI strings', () => {
    const gameSection = specimenSections.find((s) => s.title === 'Game UI strings');
    const lines = Array.isArray(gameSection.content) ? gameSection.content : [gameSection.content];
    const joined = lines.join(' ');
    for (const required of [
      'Open World Sandbox',
      'Create Character',
      'Inventory',
      'Settings',
      'Quest Complete',
      'Play Minigame',
      'Wood x10',
      'Gold 1050',
    ]) {
      assert.ok(joined.includes(required), `missing required string: ${required}`);
    }
  });

  it('includes required ambiguous glyph tests', () => {
    const section = specimenSections.find((s) => s.title === 'Ambiguous glyphs');
    const joined = (Array.isArray(section.content) ? section.content : [section.content]).join(' ');
    for (const pair of ['I', 'l', '1', 'O', '0', 'rn', 'm', 'S', '5', 'B', '8', 'Ll', 'lL']) {
      assert.ok(joined.includes(pair), `missing ambiguous glyph: ${pair}`);
    }
  });

  it('defines multiple UI sizes', () => {
    assert.ok(uiSizes.length >= 4, 'should have several UI sizes');
    assert.ok(uiSizes.includes(10) || uiSizes.includes(12), 'should include a small size');
    assert.ok(uiSizes.includes(32) || uiSizes.includes(48), 'should include a large size');
  });

  it('generates valid HTML with all concepts', () => {
    const html = createSpecimensHtml();
    assert.ok(html.includes('<!doctype html>'));
    assert.ok(html.includes('Specimen Comparison'));
    for (const c of concepts) {
      assert.ok(html.includes(c.fontFamily), `HTML should reference font family ${c.fontFamily}`);
      assert.ok(html.includes(c.label), `HTML should include label ${c.label}`);
    }
  });

  it('embeds font data as base64 in font-face rules', () => {
    const html = createSpecimensHtml();
    for (const c of concepts) {
      assert.ok(html.includes(`@font-face`), 'should have @font-face rules');
      assert.ok(html.includes(`data:font/ttf;base64,${c.base64.slice(0, 20)}`), `should embed ${c.id} font data`);
    }
  });

  it('renders size samples for each concept', () => {
    const html = createSpecimensHtml();
    assert.ok(html.includes('Size samples'));
    for (const sz of uiSizes) {
      assert.ok(html.includes(`${sz}px`), `should include ${sz}px size sample`);
    }
  });
});

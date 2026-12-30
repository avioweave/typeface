import { PageIntro, PageStack, Section } from '../lab/index.ts';

export function CoveragePage() {
  return (
    <PageStack>
      <PageIntro
        title="Unicode Coverage"
        summary="Subset and Unicode range coverage for packaged artifacts."
        utility="Tracks intended script coverage as new glyphs land."
        functions={['unicode ranges', 'subsets']}
      />
      <Section title="Coverage status">
        <p>
          No subset-tagged artifacts are packaged yet, so explicit Unicode
          coverage is still pending.
        </p>
      </Section>
      <Section title="Missing-glyph review">
        <ul>
          <li>
            <strong>Target glyph:</strong> <code>.notdef</code>
          </li>
          <li>
            <strong>Sample unsupported code points:</strong>{' '}
            <code>U+0378</code>, <code>U+0379</code>, <code>U+E000</code>
          </li>
          <li>
            <strong>Goal:</strong> unsupported-character bugs should be
            unmistakable instead of blending into normal text.
          </li>
        </ul>
      </Section>
    </PageStack>
  );
}

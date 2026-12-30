import { PageIntro, PageStack, Section } from '../lab/index.ts';

const FEATURE_TOGGLES = [
  { id: 'tnum', label: 'Tabular figures', code: 'tnum', desc: 'for timers, scores, and inventories.' },
  { id: 'pnum', label: 'Proportional figures', code: 'pnum', desc: 'for prose, labels, and mixed-case UI.' },
  { id: 'lnum', label: 'Lining figures', code: 'lnum', desc: 'for headings, stats, and uppercase-heavy UI.' },
  { id: 'onum', label: 'Old-style figures', code: 'onum', desc: 'for lore, books, and decorative reading text.' },
  { id: 'zero', label: 'Slashed zero', code: 'zero', desc: 'for codes, coordinates, and OCR-sensitive displays.' },
  { id: 'frac', label: 'Fractions', code: 'frac', desc: 'for crafting ratios, drop rates, and stat breakdowns.' },
  { id: 'ordn', label: 'Ordinals', code: 'ordn', desc: 'for ranks, chapters, and progression labels.' },
  { id: 'liga', label: 'Common ligatures', code: 'liga', desc: 'for readability-only combinations that stay OCR-safe.' },
] as const;

const SPECIMENS = [
  { label: 'Numbers', className: 'feature-sample--numbers', text: 'HP 8 | MP 13 | Gold 1050 | Timer 12:25 | Qty 0037' },
  { label: 'Lining numerals', className: 'feature-sample--lining', text: 'LEVEL 12 · HP 1050 · CODEX 2026 · ROOM B08' },
  { label: 'Old-style numerals', className: 'feature-sample--oldstyle', text: 'Chapter 3 · Volume 12 · Year 2026 · Route 5' },
  { label: 'Ambiguous characters', className: 'feature-sample--zero', text: 'O0 O-0 Room B08 · I l 1 · S 5' },
  { label: 'Fractions', className: 'feature-sample--frac', text: 'Potion 1/2 · Recipe 3/4 · Charge 5/8 · Progress 12/25' },
  { label: 'Ordinals', className: 'feature-sample--ordn', text: '1st Quest · 2nd Wave · 3rd Gate · 4th Trial' },
  { label: 'Ligatures', className: 'feature-sample--liga', text: 'office flow affix cliff raffle offline' },
] as const;

export function FeaturesPage() {
  return (
    <PageStack>
      <PageIntro
        title="OpenType Features"
        summary="Toggle tabular figures, ligatures, ordinals, fractions, and other OpenType features."
        utility="Validates that feature tags render correctly and do not break glyph disambiguation."
        functions={['tnum', 'liga', 'frac', 'zero', 'onum']}
      />
      <Section title="Feature toggles">
        <p style={{ opacity: 0.6 }}>
          Helpers are wired for future OpenType coverage. Validate each feature
          against the shipped binaries before claiming support.
        </p>
        <div className="feature-controls">
          {FEATURE_TOGGLES.map((toggle) => (
            <label key={toggle.id} className="feature-toggle" htmlFor={`feature-${toggle.id}`}>
              <strong>
                <input id={`feature-${toggle.id}`} type="checkbox" /> {toggle.label}
              </strong>
              <span>
                <code>{toggle.code}</code> {toggle.desc}
              </span>
            </label>
          ))}
        </div>
        <div className="feature-specimens">
          {SPECIMENS.map((spec) => (
            <div key={spec.label} className="feature-specimen">
              <span>{spec.label}</span>
              <strong className={`feature-sample ${spec.className}`}>
                {spec.text}
              </strong>
            </div>
          ))}
        </div>
      </Section>
    </PageStack>
  );
}

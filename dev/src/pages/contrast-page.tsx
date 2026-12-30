import { PageIntro, PageStack, Section } from '../lab/index.ts';
import { CONTRAST_SCENARIOS, CONTRAST_SIZES } from '../font-data.ts';

export function ContrastPage() {
  return (
    <PageStack>
      <PageIntro
        title="Contrast Extremes"
        summary="The font on twelve different game surfaces from light UI to OLED black."
        utility="Proves legibility across light, dark, textured, translucent, and gradient backgrounds."
        functions={['contrast scenarios', 'surface testing']}
      />
      <Section title="Surface specimens">
        <div className="contrast-grid">
          {CONTRAST_SCENARIOS.map((scenario) => (
            <div
              key={scenario.name}
              className={`contrast-sample ${scenario.className}`}
              style={{ display: 'grid', gap: 16 }}
            >
              <span className="contrast-label">{scenario.name}</span>
              {CONTRAST_SIZES.map((size) => (
                <div key={size.label}>
                  <strong
                    className="contrast-text"
                    style={{ fontSize: size.sizePx, fontWeight: size.weight }}
                  >
                    {scenario.sample}
                  </strong>
                  <span className="contrast-size-label">
                    {size.label} · {size.sizePx}px
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </Section>
    </PageStack>
  );
}

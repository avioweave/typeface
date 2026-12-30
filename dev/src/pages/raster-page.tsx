import { PageIntro, PageStack, Section } from '../lab/index.ts';
import { RASTER_SAMPLE, RASTER_SIZES } from '../font-data.ts';

export function RasterPage() {
  return (
    <PageStack>
      <PageIntro
        title="Raster Stress Sizes"
        summary="Fixed-pixel specimens to judge small-size collapse and OCR-sensitive glyph separation."
        utility="Catches rendering collapse before it ships to a real game UI."
        functions={['raster sizes', 'OCR glyphs']}
      />
      <Section title="Size specimens">
        <div className="size-grid">
          {RASTER_SIZES.map((size) => (
            <div key={size} className="size-chip">
              <span className="size-chip-label">{size}px</span>
              <strong className="size-chip-sample" style={{ fontSize: size }}>
                {RASTER_SAMPLE}
              </strong>
            </div>
          ))}
        </div>
      </Section>
    </PageStack>
  );
}

import { PageIntro, PageStack, Section } from '../lab/index.ts';

export function ArtifactsPage() {
  return (
    <PageStack>
      <PageIntro
        title="Bundled Artifacts"
        summary="Artifact inventory with file sizes, formats, and preload recommendations."
        utility="Helps integrators pick the right preload and lazy-load strategy."
        functions={['artifact manifest', 'preload']}
      />
      <Section title="Artifact inventory">
        <p>
          No generated font files are present yet. Run{' '}
          <code>npm run build</code> to populate this inventory.
        </p>
      </Section>
      <Section title="Preload guidance">
        <p>
          Preload guidance will appear after the first web font build lands.
        </p>
      </Section>
    </PageStack>
  );
}

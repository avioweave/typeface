import { PageIntro, PageStack, Section } from '../lab/index.ts';

export function PreviewPage() {
  return (
    <PageStack>
      <PageIntro
        title="Preview Specimen"
        summary="Large-scale preview of the primary type face with game UI pill samples."
        utility="Quick visual check that the font reads correctly in headline and UI contexts."
        functions={['hero specimen', 'UI pills']}
      />
      <Section title="Hero specimen">
        <p className="font-sample">
          Open World Sandbox • Character Creator • Inventory • Gold 1050
        </p>
        <p className="font-sample font-sample--small">
          I l 1 | O 0 | rn m | S 5 | B 8
        </p>
      </Section>
      <Section title="UI tone">
        <div className="ui-sample-grid">
          <div className="ui-pill">Quest Complete</div>
          <div className="ui-pill">Wood ×10</div>
          <div className="ui-pill">Settings</div>
          <div className="ui-pill">Play Minigame</div>
        </div>
      </Section>
    </PageStack>
  );
}

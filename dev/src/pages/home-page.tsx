import { DEMO_CARDS, DEMO_GROUPS } from '../demo-data.ts';
import { GroupedRouteCardGrid, PageIntro, PageStack } from '../lab/index.ts';

export function HomePage() {
  return (
    <PageStack>
      <PageIntro
        title="Font Showcase"
        eyebrow="Kognabo Font Lab"
        summary="Interactive showcase and manual testing for the Kognabo type family."
        utility="Preview fonts at various sizes, test contrast extremes, validate OpenType features, and review packaging artifacts."
        functions={['specimens', 'validation', 'packaging']}
      />
      <GroupedRouteCardGrid
        items={DEMO_CARDS}
        groups={DEMO_GROUPS}
        getGroupId={(item) => item.groupId}
      />
    </PageStack>
  );
}

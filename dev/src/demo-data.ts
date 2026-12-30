import { SHOWCASE_GROUPS, SHOWCASE_ROUTES } from './routes.ts';
import type { ShowcaseGroup, ShowcaseGroupId, ShowcaseRoute } from './routes.ts';

// The lab shell wants absolute hrefs; the route declaration stores bare segments so the
// same list can drive the Apache rewrite and the sitemap. This is the only place the two
// shapes are bridged.
export type DemoGroup = ShowcaseGroup;
export type DemoCard = Omit<ShowcaseRoute, 'path'> & { path: string };

export type { ShowcaseGroupId as DemoGroupId };

export const DEMO_GROUPS: readonly DemoGroup[] = SHOWCASE_GROUPS;

export const DEMO_CARDS: readonly DemoCard[] = SHOWCASE_ROUTES.map((route) => ({
  ...route,
  path: `/${route.path}`,
}));

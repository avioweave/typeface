import routing from '../../showcase-routes.json';

// The showcase route list lives in showcase-routes.json so the router, the generated
// .htaccess rewrite, and sitemap.xml cannot drift apart (#211). Adding a page means
// adding an entry there and a loader in PAGE_LOADERS below — nothing else.

export type ShowcaseGroupId = 'specimen' | 'validation' | 'packaging';

export type ShowcaseGroup = {
  id: ShowcaseGroupId;
  label: string;
  summary: string;
};

export type ShowcaseRoute = {
  /** URL segment under the app root, with no leading slash. */
  path: string;
  groupId: ShowcaseGroupId;
  title: string;
  description: string;
  summary: string;
  utility: string;
  functions: readonly string[];
};

export const SITE_ORIGIN: string = routing.origin;
export const SHOWCASE_GROUPS: readonly ShowcaseGroup[] = routing.groups as readonly ShowcaseGroup[];
export const SHOWCASE_ROUTES: readonly ShowcaseRoute[] = routing.routes as readonly ShowcaseRoute[];

export const SHOWCASE_ROUTE_PATHS: readonly string[] = SHOWCASE_ROUTES.map((route) => route.path);

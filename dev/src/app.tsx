import type { ComponentType } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { RouteHydrateFallback } from '@kognabo/lab-controls/app';
import {
  AppShell,
  LabErrorBoundary,
  LabThemeProvider,
  RouteErrorElement,
} from './lab/index.ts';
import { SHOWCASE_ROUTES } from './routes.ts';

type PageModule = Record<string, unknown>;

// One entry per route in showcase-routes.json. The import specifiers have to be literal
// so Vite can split each page into its own chunk, which is why this record cannot be
// generated from the route list — but scripts/showcase-routes.test.mjs asserts the two
// stay in step, so a route added without a loader fails `npm run verify` (#211).
const PAGE_LOADERS: Record<string, () => Promise<PageModule>> = {
  compare: () => import('./pages/compare-page.tsx'),
  preview: () => import('./pages/preview-page.tsx'),
  raster: () => import('./pages/raster-page.tsx'),
  contrast: () => import('./pages/contrast-page.tsx'),
  features: () => import('./pages/features-page.tsx'),
  mono: () => import('./pages/mono-page.tsx'),
  coverage: () => import('./pages/coverage-page.tsx'),
  artifacts: () => import('./pages/artifacts-page.tsx'),
};

// Page modules name their export after the route: compare -> ComparePage. Deriving the
// name beats scanning the module for "the first function" — a page that grows a helper
// export would otherwise start rendering the helper.
export function pageExportName(routePath: string): string {
  const pascal = routePath
    .split('-')
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join('');
  return `${pascal}Page`;
}

function pickComponent(module: PageModule, routePath: string): ComponentType {
  const exportName = pageExportName(routePath);
  const component = module[exportName];
  if (typeof component !== 'function') {
    throw new Error(`Page module for route "${routePath}" does not export ${exportName}`);
  }
  return component as ComponentType;
}

const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    errorElement: <RouteErrorElement />,
    HydrateFallback: RouteHydrateFallback,
    children: [
      {
        index: true,
        errorElement: <RouteErrorElement />,
        lazy: async () => ({
          Component: (await import('./pages/home-page.tsx')).HomePage,
          HydrateFallback: RouteHydrateFallback,
        }),
      },
      ...SHOWCASE_ROUTES.map((route) => {
        const load = PAGE_LOADERS[route.path];
        if (!load) {
          throw new Error(
            `showcase-routes.json declares route "${route.path}" but PAGE_LOADERS has no entry for it`
          );
        }

        return {
          path: route.path,
          errorElement: <RouteErrorElement />,
          lazy: async () => ({
            Component: pickComponent(await load(), route.path),
            HydrateFallback: RouteHydrateFallback,
          }),
        };
      }),
    ],
  },
]);

export function App() {
  return (
    <LabThemeProvider>
      <LabErrorBoundary
        title="The font lab crashed"
        summary="The testing surface hit an unexpected render failure."
        detailsTitle="Font lab error details"
      >
        <RouterProvider router={router} />
      </LabErrorBoundary>
    </LabThemeProvider>
  );
}

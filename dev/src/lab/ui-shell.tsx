import { useState } from 'react';
import { ReactRouterConfiguredKognaboGroupedLabAppShell } from '@kognabo/lab-controls';
import { DEMO_CARDS, DEMO_GROUPS } from '../demo-data.ts';
import repoLogoUrl from '../../../repo/repo-logo-masked.png';

const FONT_LAB_BRAND = {
  title: 'Kognabo Font',
  description:
    'Showcase and manual testing for the Kognabo type family.',
  logoSrc: repoLogoUrl,
  logoAlt: 'Kognabo Font repository logo',
};

export {
  ReactRouterGroupedRouteCardGrid as GroupedRouteCardGrid,
  ReactRouterGroupedRouteList as GroupedRouteList,
} from '@kognabo/lab-controls';

export function AppShell() {
  const [navOpen, setNavOpen] = useState(false);

  return (
    <div className={navOpen ? 'lab-shell lab-shell--nav-open' : 'lab-shell'}>
      <button
        type="button"
        className="lab-nav-toggle"
        aria-expanded={navOpen}
        onClick={() => {
          setNavOpen((open) => !open);
        }}
      >
        {navOpen ? '✕' : '☰'}
        <span>{navOpen ? 'Close' : 'Menu'}</span>
      </button>

      <ReactRouterConfiguredKognaboGroupedLabAppShell
        brand={FONT_LAB_BRAND}
        items={DEMO_CARDS}
        groups={DEMO_GROUPS}
        groupIdKey="groupId"
        sidebarClassName="lab-shell-sidebar"
        repositoryHref="https://git.lewismoten.com/kognabo/font"
        repositoryLabel="Font Repo"
        includeLabControlsRepository={false}
      />
    </div>
  );
}

import { Link, useRouterState } from "@tanstack/react-router";

import { useI18n } from "@/lib/i18n";

import { hubForPath, isPageActive, isTabActive, tabPages } from "./hubs";
import { useHubAccess } from "./use-hub-access";

/**
 * Tab bar for the hub that owns the current page, plus a smaller strip for the pages merged
 * under the active tab (e.g. Orders · Refunds). Client-side links only.
 */
export function HubTabs() {
  const { t } = useI18n();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { hubs } = useHubAccess();
  const owner = hubForPath(pathname);
  const hub = owner ? hubs.find((h) => h.id === owner.id) : undefined;
  if (!hub) return null;
  const activeTab = hub.tabs.find((tab) => isTabActive(pathname, tab));
  const subPages = activeTab && (activeTab.children?.length ?? 0) > 0 ? tabPages(activeTab) : [];
  if (hub.tabs.length < 2 && subPages.length === 0) return null;

  return (
    <div className="mb-5 space-y-2">
      {hub.tabs.length > 1 && (
        <nav
          aria-label={t(hub.labelKey)}
          className="scrollbar-thin flex animate-fade-in gap-1 overflow-x-auto rounded-2xl border bg-card p-1.5 shadow-sm"
        >
          {hub.tabs.map((tab) => {
            const Icon = tab.icon;
            const active = isTabActive(pathname, tab);
            return (
              <Link
                key={tab.to}
                to={tab.to}
                aria-current={active ? "page" : undefined}
                className={`group inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition-all duration-300 ${
                  active
                    ? "bg-gradient-module text-white shadow-glow"
                    : "text-muted-foreground hover:bg-tint hover:text-foreground"
                }`}
              >
                <Icon
                  className={`size-4 transition-transform duration-300 ${active ? "scale-110" : "group-hover:-translate-y-0.5 group-hover:scale-110"}`}
                />
                {t(tab.labelKey)}
              </Link>
            );
          })}
        </nav>
      )}
      {subPages.length > 0 && (
        <nav aria-label={t(activeTab!.labelKey)} className="scrollbar-thin flex gap-1 overflow-x-auto border-b">
          {subPages.map((page) => {
            const active = isPageActive(pathname, page) && !subPages.some((p) => p !== page && p.to.length > page.to.length && isPageActive(pathname, p));
            return (
              <Link
                key={page.to}
                to={page.to}
                aria-current={active ? "page" : undefined}
                className={`-mb-px inline-flex min-h-10 shrink-0 items-center border-b-2 px-3 text-sm font-medium transition-colors ${
                  active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {t(page.labelKey)}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}

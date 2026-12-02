import { useMemo } from "react";

import { useAuth } from "@/lib/auth";
import { personalAccess, routeAccessFor } from "@/lib/nav-access";

import { HUBS, type Hub, type HubTab } from "./hubs";

/** Hubs and tabs filtered by role route-map, partner tier, overrides and permissions (single rule for sidebar + tabs). */
export function useHubAccess() {
  const { me, can } = useAuth();
  const access = useMemo(() => routeAccessFor(me?.roleNames), [me?.roleNames]);
  const isSuperAdmin = me?.roleNames.includes("Super Admin") ?? false;
  const isPartner = me?.roleNames.includes("Partner") ?? false;
  // An account that is only a partner follows the owner's "what partners see" switches,
  // so a tab shows only when its permission is on (never a page that says "no access").
  const partnerOnly = isPartner && (me?.roleNames.every((r) => r === "Partner") ?? false);

  return useMemo(() => {
    const allowedTab = (hub: Hub) => (tab: HubTab) => {
      if (!me) return false;
      if (me.navOverrides[tab.to] === true) return true;
      return (
        personalAccess(me, access, tab.to, hub.path) &&
        ((access.governed && !partnerOnly) ||
          !tab.permission ||
          can(tab.permission) ||
          (tab.anyPermission ?? []).some(can) ||
          (tab.partnerVisible && isPartner)) &&
        (!tab.superAdminOnly || isSuperAdmin)
      );
    };
    // A tab stays when its own page or any page merged under it is allowed. If only a child is
    // allowed, that child takes the tab's place so the link never lands on a blocked page.
    const visibleTabs = (hub: Hub): HubTab[] =>
      hub.tabs.flatMap((tab) => {
        const ok = allowedTab(hub);
        const children = (tab.children ?? []).filter(ok);
        if (ok(tab)) return [{ ...tab, children }];
        const [first, ...rest] = children;
        return first ? [{ ...first, children: rest }] : [];
      });
    const hubs: Hub[] = HUBS.map((hub) => ({ ...hub, tabs: visibleTabs(hub) })).filter(
      (hub) => hub.tabs.length > 0,
    );
    return { hubs, ready: Boolean(me) };
  }, [access, can, isPartner, isSuperAdmin, me, partnerOnly]);
}

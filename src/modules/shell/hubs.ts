import {
  Armchair,
  ConciergeBell,
  BadgePercent,
  ClipboardCheck,
  Coins,
  FlaskConical,
  IdCard,
  KeyRound,
  NotebookTabs,
  ReceiptText,
  ScrollText,
  BarChart3,
  BookOpen,
  Boxes,
  Coffee,
  Handshake,
  ListPlus,
  Landmark,
  LineChart,
  LayoutDashboard,
  QrCode,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Truck,
  Warehouse,
  Undo2,
  Wallet,
} from "lucide-react";

/**
 * The navigation hubs. Each hub is one sidebar link; its tabs are the main pages. A tab can
 * group related pages as `children`: they keep their own URL and features, and show as a
 * second, smaller tab strip once you are inside the group (e.g. Stock → Warehouse & bar).
 */
export type HubTab = {
  to: string;
  labelKey: string;
  icon: typeof LayoutDashboard;
  permission?: string;
  superAdminOnly?: boolean;
  /** Also visible to signed-in partners, who only ever see their own share. */
  partnerVisible?: boolean;
  /** Extra permissions that also unlock the tab. */
  anyPermission?: string[];
  /** Pages merged under this tab. */
  children?: HubTab[];
};

export type Hub = {
  id: "home" | "operations" | "supply" | "catalog" | "finance" | "team" | "settings" | "governance";
  /** Entry URL of the hub; opens the first tab the user may see. */
  path: string;
  labelKey: string;
  icon: typeof LayoutDashboard;
  tabs: HubTab[];
  /** Detail pages that belong to this hub without being a tab. */
  extraPrefixes?: string[];
};

export const HUBS: Hub[] = [
  {
    id: "home",
    path: "/dashboard",
    labelKey: "hub.home",
    icon: LayoutDashboard,
    tabs: [{ to: "/dashboard", labelKey: "nav.dashboard", icon: LayoutDashboard }],
  },
  {
    id: "operations",
    path: "/operations",
    labelKey: "hub.operations",
    icon: ShoppingCart,
    tabs: [
      {
        to: "/pos",
        labelKey: "nav.pos",
        icon: ShoppingCart,
        permission: "pos.view",
        children: [
          { to: "/floor", labelKey: "nav.floor", icon: Armchair, permission: "pos.view" },
          {
            to: "/bar-orders",
            labelKey: "nav.barOrders",
            icon: ConciergeBell,
            permission: "pos.view",
          },
        ],
      },
      {
        to: "/orders",
        labelKey: "nav.orders",
        icon: Receipt,
        permission: "pos.view",
        children: [
          { to: "/refunds", labelKey: "nav.refunds", icon: Undo2, permission: "pos.view" },
        ],
      },
    ],
    extraPrefixes: ["/shifts"],
  },
  {
    id: "supply",
    path: "/supply",
    labelKey: "hub.supply",
    icon: Boxes,
    tabs: [
      {
        to: "/inventory",
        labelKey: "nav.inventory",
        icon: Boxes,
        permission: "inventory.view",
        children: [
          {
            to: "/warehouse",
            labelKey: "nav.warehouse",
            icon: Warehouse,
            permission: "inventory.view",
          },
        ],
      },
      {
        to: "/stocktake",
        labelKey: "nav.stocktake",
        icon: ClipboardCheck,
        permission: "inventory.view",
      },
      { to: "/purchases", labelKey: "nav.purchases", icon: Truck, permission: "purchases.view" },
    ],
  },
  {
    id: "catalog",
    path: "/menu-studio",
    labelKey: "hub.catalog",
    icon: Coffee,
    tabs: [
      {
        to: "/menu-studio",
        labelKey: "nav.menu",
        icon: Coffee,
        permission: "products.view",
        children: [
          {
            to: "/recipes",
            labelKey: "nav.recipes",
            icon: FlaskConical,
            permission: "inventory.view",
          },
          { to: "/addons", labelKey: "nav.addons", icon: ListPlus, permission: "products.view" },
        ],
      },
      { to: "/offers", labelKey: "nav.offers", icon: BadgePercent, permission: "products.view" },
      { to: "/loyalty", labelKey: "nav.loyalty", icon: Coins, permission: "loyalty.view" },
    ],
  },
  {
    id: "finance",
    path: "/finance",
    labelKey: "hub.finance",
    icon: Wallet,
    tabs: [
      { to: "/money", labelKey: "nav.money", icon: Landmark, permission: "expenses.view" },
      { to: "/expenses", labelKey: "nav.expenses", icon: ReceiptText, permission: "expenses.view" },
      {
        to: "/pnl",
        labelKey: "nav.pnl",
        icon: LineChart,
        permission: "reports.profit",
        anyPermission: ["partners.view_profit"],
        children: [
          {
            to: "/partners",
            labelKey: "nav.partners",
            icon: Handshake,
            permission: "partners.view",
            partnerVisible: true,
          },
          {
            to: "/partner-tabs",
            labelKey: "nav.partnerTabs",
            icon: NotebookTabs,
            permission: "partners.view",
            partnerVisible: true,
          },
        ],
      },
      { to: "/insights", labelKey: "nav.insights", icon: BarChart3, permission: "reports.sales" },
    ],
    extraPrefixes: ["/treasury"],
  },
  {
    id: "team",
    path: "/hr",
    labelKey: "hub.team",
    icon: IdCard,
    tabs: [
      {
        to: "/hr",
        labelKey: "nav.hr",
        icon: IdCard,
        permission: "payroll.view",
        anyPermission: ["users.view"],
        partnerVisible: true,
        children: [
          { to: "/roles", labelKey: "nav.roles", icon: KeyRound, permission: "users.manage_roles" },
        ],
      },
    ],
    extraPrefixes: ["/staff", "/users"],
  },
  {
    id: "settings",
    path: "/settings",
    labelKey: "hub.settings",
    icon: Settings,
    tabs: [
      {
        to: "/settings",
        labelKey: "nav.settings",
        icon: Settings,
        permission: "settings.view",
        children: [
          { to: "/qr", labelKey: "nav.qr", icon: QrCode, permission: "products.view" },
          { to: "/audit", labelKey: "nav.audit", icon: ScrollText, permission: "audit.view" },
          { to: "/guide", labelKey: "nav.guide", icon: BookOpen },
        ],
      },
    ],
    extraPrefixes: ["/governance"],
  },
];

/** A tab and every page merged under it. */
export function tabPages(tab: HubTab): HubTab[] {
  return [tab, ...(tab.children ?? [])];
}

const matches = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** The hub that owns a URL, if any. */
export function hubForPath(path: string): Hub | undefined {
  return HUBS.find(
    (hub) =>
      matches(path, hub.path) ||
      hub.tabs.some((tab) => tabPages(tab).some((page) => matches(path, page.to))) ||
      (hub.extraPrefixes ?? []).some((prefix) => matches(path, prefix)),
  );
}

/** True on the tab's own page and on any page merged under it. */
export function isTabActive(path: string, tab: HubTab) {
  return tabPages(tab).some((page) => matches(path, page.to));
}

/** The exact page (tab or merged child) for a URL — used for the second tab strip. */
export function isPageActive(path: string, page: HubTab) {
  return matches(path, page.to);
}

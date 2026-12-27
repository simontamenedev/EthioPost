import {
  Building2, FileSpreadsheet, Folder, Handshake, Landmark, LayoutDashboard, MapPinned, Palette,
  Percent, ReceiptText, Tags, Target, UserCog, UserPlus, Users,
  type LucideIcon, type LucideProps,
} from "lucide-react";

export type NavKey =
  | "overview" | "transactions" | "registrations" | "upgrades" | "imports" | "reports" | "targets"
  | "districts" | "branches" | "agents"
  | "fsps" | "service-types" | "commission-rules" | "crm"
  | "commission-rates" // legacy page, kept so existing `active` props still type-check
  | "users" | "roles" | "branding"
  | "ngo-allocations" | "ngo-beneficiaries" | "ngo-contributions" | "ngo-dashboard" | "ngo-disbursements" | "ngo-donors" | "ngo-funds" | "ngo-ledger" | "ngo-programs" | "ngo-regions" | "ngo-tenants";

export type NavItem = {
  label: string;
  href: string;
  key: NavKey;
  icon: LucideIcon;
  /** Platform admins only. */
  adminOnly?: boolean;
  /** Shown only to these roles. */
  roles?: string[];
  /** Also shown to users who belong to an organization. */
  tenant?: boolean;
  /** Permission module: the user needs "view" on it. */
  module?: string;
  /** Extra classes for icons that carry their own colour (e.g. the yellow Files folder). */
  iconClassName?: string;
};
export type NavSection = { title: string; items: NavItem[] };

export type NavUser = {
  role?: string;
  tenant_id?: string | null;
  permissions?: Record<string, string[]> | null;
};

/** Yellow filled folder used for "Files". Accepts the same props as any Lucide icon. */
const FolderIcon = (({ size = 18, className, ...props }: LucideProps) => (
  <Folder
    size={size}
    strokeWidth={1.4}
    className={`shrink-0 fill-[#f3ad1c] text-[#f3ad1c] ${className ?? ""}`}
    {...props}
  />
)) as LucideIcon;

/* Edit hrefs here to match your routes. */
export const navSections: NavSection[] = [
  {
    title: "Workspace",
    items: [{ label: "Overview", href: "/dashboard", key: "overview", icon: LayoutDashboard }],
  },
  {
    title: "Agent performance",
    items: [
      { label: "Transactions", href: "/transactions", key: "transactions", icon: ReceiptText },
      { label: "Registrations", href: "/registrations", key: "registrations", icon: UserPlus },
      { label: "Upgrades", href: "/upgrades", key: "upgrades", icon: FileSpreadsheet },
      { label: "Files", href: "/imports", key: "imports", icon: FolderIcon, module: "imports" },
    ],
  },
  {
    title: "Master data",
    items: [
      { label: "Districts", href: "/districts", key: "districts", icon: MapPinned, module: "districts" },
      { label: "Branches", href: "/branches", key: "branches", icon: Building2, module: "branches" },
      { label: "Agents", href: "/agents", key: "agents", icon: Users, module: "agents" },
    ],
  },
  {
    title: "Commission",
    items: [
      { label: "Service providers", href: "/fsps", key: "fsps", icon: Landmark, module: "fsps" },
      { label: "Service types", href: "/service-types", key: "service-types", icon: Tags, module: "service_types" },
      { label: "Commission rules", href: "/commission-rules", key: "commission-rules", icon: Percent, module: "commission_rules" },
      // Legacy flat-percent page. Remove once apply_commission uses commission rules.
      { label: "Commission rates (legacy)", href: "/commission-rates", key: "commission-rates", icon: Percent, module: "commission_rates" },
      { label: "Annual targets", href: "/targets", key: "targets", icon: Target, module: "service_type_targets" },
    ],
  },
  {
    title: "User management",
    items: [
      { label: "Users", href: "/users", key: "users", icon: UserCog, module: "users", tenant: true },
      // { label: "Roles & permissions", href: "/roles", key: "roles", icon: ShieldCheck },
    ],
  },
  {
    title: "Partnerships",
    items: [{ label: "Partnerships", href: "/crm", key: "crm", icon: Handshake, module: "crm" }],
  },
  {
    title: "NGO funds",
    items: [
      { label: "Fund dashboard", href: "/ngo/dashboard", key: "ngo-dashboard", icon: LayoutDashboard, module: "programs", tenant: true },
      { label: "Programs", href: "/ngo/programs", key: "ngo-programs", icon: Target, module: "programs", tenant: true },
      { label: "Funds", href: "/ngo/funds", key: "ngo-funds", icon: Landmark, module: "funds", tenant: true },
      { label: "Donors", href: "/ngo/donors", key: "ngo-donors", icon: Handshake, module: "donors", tenant: true },
      { label: "Contributions", href: "/ngo/contributions", key: "ngo-contributions", icon: ReceiptText, module: "contributions", tenant: true },
      { label: "Allocations", href: "/ngo/allocations", key: "ngo-allocations", icon: Percent, module: "allocations", tenant: true },
      { label: "Beneficiaries", href: "/ngo/beneficiaries", key: "ngo-beneficiaries", icon: Users, module: "beneficiaries", tenant: true },
      { label: "Disbursements", href: "/ngo/disbursements", key: "ngo-disbursements", icon: FileSpreadsheet, module: "disbursements", tenant: true },
      { label: "Ledger", href: "/ngo/ledger", key: "ngo-ledger", icon: Tags, module: "ledger", tenant: true },
      { label: "Regions", href: "/ngo/regions", key: "ngo-regions", icon: MapPinned, module: "regions", tenant: true },
      { label: "Organizations", href: "/ngo/tenants", key: "ngo-tenants", icon: Building2, module: "tenants" },
    ],
  },
  {
    title: "Settings",
    items: [
      { label: "Branding", href: "/settings/branding", key: "branding", icon: Palette, roles: ["tenant_admin"], tenant: true },
    ],
  },
];

const allItems = navSections.flatMap((s) => s.items);

/** Pages every signed-in user may open, even though they are not in the menu. */
const ALWAYS_OPEN = ["/profile", "/account"];

const matches = (href: string, pathname: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");

export const isTenantUser = (user?: NavUser | null) =>
  Boolean(user?.tenant_id) && user?.role !== "platform_admin";

export function canSee(user: NavUser | null | undefined, item: NavItem): boolean {
  if (item.roles) return item.roles.includes(user?.role ?? "");
  if (user?.role === "platform_admin") return true;
  if (item.adminOnly) return false;
  if (isTenantUser(user) && !item.tenant) return false;
  if (item.key === "overview") return true;
  return Boolean(item.module && user?.permissions?.[item.module]?.includes("view"));
}

export function visibleSections(user?: NavUser | null): NavSection[] {
  return navSections
    .map((s) => ({ ...s, items: s.items.filter((i) => canSee(user, i)) }))
    .filter((s) => s.items.length > 0);
}

export function canOpen(user: NavUser, pathname: string): boolean {
  if (ALWAYS_OPEN.some((href) => matches(href, pathname))) return true;
  const item = allItems.find((i) => matches(i.href, pathname));
  if (item) return canSee(user, item);
  return !isTenantUser(user); // organization users: menu pages only
}

export function homeFor(user: NavUser): string | undefined {
  const items = visibleSections(user).flatMap((s) => s.items);
  return (items.find((i) => i.key === "ngo-dashboard") ?? items[0])?.href;
}

/** Used when the `active` prop is not passed (e.g. shell placed in a layout). */
export function resolveActive(pathname: string): NavKey | undefined {
  return allItems.find((i) => matches(i.href, pathname))?.key;
}
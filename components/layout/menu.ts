import {
  Building2,
  LayoutDashboard,
  Plus,
  Settings,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import type { UnitPaths } from "@/lib/vmv/unit-paths";
import type { CanonicalVastRole } from "@/types/user";

export interface MenuItem {
  href: string;
  label: string;
  Icon: LucideIcon;
  isActive: boolean;
  /** Shows the ways to add a profile in a window instead of leaving the page. */
  opensAddProfile?: boolean;
}

const NEW_UNIT = "/vmv-admin/editunit";

/**
 * The menu of an administrator. It depends only on who is signed in, never on the page, so the same
 * options are in the same place everywhere. Members have the sections of the Matches page instead,
 * and visitors have nothing to choose from before they sign in.
 */
export function adminMenu(
  role: CanonicalVastRole,
  pathname: string,
  /** The bureau that a UnitAdmin works in. */
  adminPaths?: UnitPaths
): MenuItem[] {
  if (role === "VMV_ADMIN") {
    const isNewUnit = pathname === NEW_UNIT;
    return [
      {
        href: "/vmv-admin",
        label: "Units",
        Icon: Building2,
        // Everything else a VMVAdmin can open belongs to one of the units.
        isActive: !isNewUnit && pathname !== "/" && pathname !== "/yetvastauth",
      },
      { href: NEW_UNIT, label: "Add Unit", Icon: Plus, isActive: isNewUnit },
    ];
  }
  if (role !== "UNIT_ADMIN") return [];

  const dashboard = { label: "Unit Dashboard", Icon: LayoutDashboard };
  if (!adminPaths) {
    return [{ ...dashboard, href: "/unitadmin", isActive: pathname === "/unitadmin" }];
  }
  const { home, addProfile, settings } = adminPaths;
  return [
    { ...dashboard, href: home, isActive: pathname === home || pathname === "/unitadmin" },
    {
      href: addProfile,
      label: "Add Profile",
      Icon: UserPlus,
      isActive: pathname === addProfile,
      opensAddProfile: true,
    },
    {
      href: settings,
      label: "Unit Settings",
      Icon: Settings,
      isActive: pathname === settings || pathname.startsWith("/editunit/"),
    },
  ];
}

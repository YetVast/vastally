"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  ClipboardList,
  LayoutDashboard,
  Settings,
  Users,
} from "lucide-react";
import styles from "./VmvAdmin.module.css";

const NAV_ITEMS = [
  { href: "/vmv-admin", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/vmv-admin/applications", label: "Unit Applications", icon: ClipboardList },
  { href: "/vmv-admin/units", label: "Units", icon: Building2 },
  { href: "/vmv-admin/unit-admins", label: "UnitAdmins", icon: Users },
  { href: "/vmv-admin/settings", label: "Platform Settings", icon: Settings },
];

export function VmvAdminNav() {
  const pathname = usePathname();

  return (
    <nav className={styles.subNav} aria-label="VMVAdmin navigation">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`${styles.subNavLink} ${active ? styles.subNavLinkActive : ""}`}
          >
            <Icon size={16} />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

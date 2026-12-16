"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, Plus } from "lucide-react";
import styles from "./VmvAdmin.module.css";

export function VmvAdminNav() {
  const pathname = usePathname() || "/vmv-admin";

  const isUnitsActive = pathname === "/vmv-admin";
  const isAddUnitActive = pathname === "/vmv-admin/editunit";

  return (
    <nav className={styles.subNav} aria-label="VMVAdmin navigation">
      <Link
        href="/vmv-admin"
        className={`${styles.subNavLink} ${isUnitsActive ? styles.activeSubNavLink : ""}`}
      >
        <Building2 size={16} />
        Units
      </Link>
      <Link
        href="/vmv-admin/editunit"
        className={`${styles.subNavLink} ${isAddUnitActive ? styles.activeSubNavLink : ""}`}
      >
        <Plus size={16} />
        Add Unit
      </Link>
    </nav>
  );
}

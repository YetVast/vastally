"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  LogOut,
  Plus,
  Settings,
  ShieldCheck,
  UserCircle2,
  type LucideIcon,
} from "lucide-react";
import { formatRoleLabel } from "@/lib/auth/role-utils";
import { initialsOf } from "@/lib/ui/initials";
import { onPlainClick } from "@/lib/ui/plain-click";
import { useCloseOnOutsideClick } from "@/lib/ui/useDismiss";
import type { UnitPaths } from "@/lib/vmv/unit-paths";
import type { CanonicalVastRole, VastSessionUser } from "@/types/user";
import styles from "./Navbar.module.css";

interface AccountMenuProps {
  user: VastSessionUser;
  role: CanonicalVastRole;
  pathname: string;
  /** Only members have pages of their own. */
  memberPaths: UnitPaths | null;
  onAddProfile: () => void;
}

/** The button with the name of the signed-in person, and the menu behind it. */
export function AccountMenu({ user, role, pathname, memberPaths, onAddProfile }: AccountMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);
  const menuRef = useCloseOnOutsideClick<HTMLDetailsElement>(isOpen, close);
  const name = user.displayName || user.email || user.yvUserId;

  const item = (
    href: string,
    Icon: LucideIcon,
    label: string,
    onClick: React.MouseEventHandler = close
  ) => {
    const isCurrent = pathname === href;
    return (
      <Link
        href={href}
        role="menuitem"
        aria-current={isCurrent ? "page" : undefined}
        className={`${styles.profileMenuItem} ${isCurrent ? styles.profileMenuItemActive : ""}`}
        onClick={onClick}
      >
        <Icon size={17} aria-hidden="true" />
        <span>{label}</span>
      </Link>
    );
  };

  return (
    <details
      ref={menuRef}
      className={styles.profileMenu}
      open={isOpen}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary className={styles.userBadge}>
        <span className={styles.avatar} aria-hidden="true">
          {initialsOf(name)}
        </span>
        {/* The name is only seen where there is room for it, but always read aloud. */}
        <span className={styles.accountNameText} aria-hidden="true">
          {name}
        </span>
        <span className="vmvReadAloud">{`${name}, account menu`}</span>
        <ChevronDown size={14} className={styles.profileChevron} aria-hidden="true" />
      </summary>
      <div className={styles.profileDropdown} role="menu" aria-label="User profile menu">
        <div className={styles.profileHeader}>
          <span className={styles.profileName}>{name}</span>
          {user.email && <span className={styles.profileEmail}>{user.email}</span>}
          <span className={styles.roleTag}>{formatRoleLabel(role)}</span>
        </div>
        <div className={styles.profileDivider} role="separator" />
        {memberPaths && (
          <>
            {item(memberPaths.myProfile, UserCircle2, "My Profile")}
            {item(
              memberPaths.addProfile,
              Plus,
              "Add Profile",
              onPlainClick(() => {
                close();
                onAddProfile();
              })
            )}
            {item(memberPaths.settings, Settings, "Account Settings")}
            <div className={styles.profileDivider} role="separator" />
          </>
        )}
        {item("/yetvastauth", ShieldCheck, "Yet Vast Auth")}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a server route, not a page */}
        <a
          href="/api/auth/signout"
          role="menuitem"
          className={`${styles.profileMenuItem} ${styles.profileSignOutItem}`}
        >
          <LogOut size={17} aria-hidden="true" />
          <span>Sign Out</span>
        </a>
      </div>
    </details>
  );
}

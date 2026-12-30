"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { AddProfileModal } from "@/components/add-profile/AddProfileModal";
import { normalizeRole } from "@/lib/auth/role-utils";
import { onPlainClick } from "@/lib/ui/plain-click";
import { DEFAULT_LEGACY_UNIT_SLUG, RESERVED_UNIT_SLUGS } from "@/lib/vmv/slug";
import { signInHref, unitPaths } from "@/lib/vmv/unit-paths";
import type { CanonicalVastRole, VastSessionUser } from "@/types/user";
import { AccountMenu } from "./AccountMenu";
import { Brand, PLATFORM_NAME } from "./Brand";
import { MatchesNavLinks } from "./MatchesNavLinks";
import { adminMenu } from "./menu";
import { ThemeToggle } from "./ThemeToggle";
import styles from "./Navbar.module.css";

export interface NavbarUnitSummary {
  unitId: string;
  slug: string;
  displayName: string;
}

interface NavbarProps {
  user: VastSessionUser | null;
  platformRole?: CanonicalVastRole | null;
  assignedUnits?: NavbarUnitSummary[];
  activeUnits?: NavbarUnitSummary[];
  /** The bureau that a member has joined. It stays in the menu on pages outside any bureau. */
  memberUnitSlug?: string;
}

export function Navbar({
  user,
  platformRole = null,
  assignedUnits = [],
  activeUnits = [],
  memberUnitSlug,
}: NavbarProps) {
  const pathname = usePathname() || "/";
  const [isAddProfileOpen, setIsAddProfileOpen] = useState(false);

  const [firstSegment = "", section, ...rest] = pathname.toLowerCase().split("/").filter(Boolean);
  /** The bureau whose pages are open, if any. */
  const pageUnitSlug = RESERVED_UNIT_SLUGS.has(firstSegment) ? "" : firstSegment;
  const isSharedProfilePage = pageUnitSlug && section === "profile" && rest.length === 1;
  if (isSharedProfilePage) return null;

  const role = user && (platformRole ?? normalizeRole(user.role));
  const isMember = role === "SEEKER";

  /** The bureau that a UnitAdmin works in; the menu stays on it wherever they are. */
  const adminUnit =
    role === "UNIT_ADMIN"
      ? (assignedUnits.find(({ slug }) => slug === pageUnitSlug) ?? assignedUnits[0])
      : undefined;
  // A member stays in their own bureau, also at an address that belongs to another one or to none.
  const memberSlug = memberUnitSlug || pageUnitSlug || DEFAULT_LEGACY_UNIT_SLUG;
  const memberPaths = unitPaths(memberSlug);
  const items = role ? adminMenu(role, pathname, adminUnit && unitPaths(adminUnit.slug)) : [];

  const brand = { href: "/", title: PLATFORM_NAME, subtitle: "VastMatchesVerse" };
  if (role === "VMV_ADMIN") {
    brand.href = "/vmv-admin";
    brand.subtitle = "VMVAdmin Console";
  } else if (role === "UNIT_ADMIN") {
    brand.href = adminUnit ? unitPaths(adminUnit.slug).home : "/unitadmin";
    brand.title = adminUnit?.displayName ?? PLATFORM_NAME;
    brand.subtitle = "UnitAdmin Workspace";
  } else {
    const slug = isMember ? memberSlug : pageUnitSlug;
    const unit = activeUnits.find((candidate) => candidate.slug === slug);
    if (unit) {
      brand.href = unitPaths(slug).home;
      brand.title = unit.displayName;
      brand.subtitle = PLATFORM_NAME;
    }
  }

  return (
    <header className={styles.header}>
      <div className={styles.container}>
        <Brand {...brand} />

        {(isMember || items.length > 0) && (
          <nav className={styles.navLinks} aria-label="Primary navigation" data-bottom-bar>
            {isMember ? (
              <MatchesNavLinks pathname={pathname} href={memberPaths.matches} />
            ) : (
              items.map(({ href, label, Icon, isActive, opensAddProfile }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={isActive ? "page" : undefined}
                  className={`${styles.navLink} ${isActive ? styles.activeNavLink : ""}`}
                  onClick={
                    opensAddProfile ? onPlainClick(() => setIsAddProfileOpen(true)) : undefined
                  }
                >
                  <Icon size={18} aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              ))
            )}
          </nav>
        )}

        <div className={styles.authControls}>
          <ThemeToggle />
          {user && role ? (
            <AccountMenu
              key={pathname}
              user={user}
              role={role}
              pathname={pathname}
              memberPaths={isMember ? memberPaths : null}
              onAddProfile={() => setIsAddProfileOpen(true)}
            />
          ) : (
            <a
              href={pathname === "/" ? "/api/auth/signin" : signInHref(pathname)}
              className={styles.signInButton}
            >
              <ShieldCheck size={16} aria-hidden="true" />
              <span>Sign in</span>
            </a>
          )}
        </div>
      </div>
      {user && (
        <AddProfileModal
          open={isAddProfileOpen}
          onClose={() => setIsAddProfileOpen(false)}
          unitSlug={
            adminUnit?.slug ?? (pageUnitSlug || memberUnitSlug || DEFAULT_LEGACY_UNIT_SLUG)
          }
        />
      )}
    </header>
  );
}

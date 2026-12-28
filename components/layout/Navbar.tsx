"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { AddProfileModal } from "@/components/add-profile/AddProfileModal";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { normalizeRole } from "@/lib/auth/role-utils";
import { onPlainClick } from "@/lib/ui/plain-click";
import { DEFAULT_LEGACY_UNIT_SLUG, RESERVED_UNIT_SLUGS } from "@/lib/vmv/slug";
import { signInHref, unitPaths } from "@/lib/vmv/unit-paths";
import type { CanonicalVastRole, VastSessionUser } from "@/types/user";
import { AccountMenu } from "./AccountMenu";
import { MatchesNavLinks } from "./MatchesNavLinks";
import { ThemeToggle } from "./ThemeToggle";
import styles from "./Navbar.module.css";

const PLATFORM_NAME = "Vivaha Maha Vedika";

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
  /** Unit that member links point at on pages outside any unit, such as the landing page. */
  memberUnitSlug?: string;
}

interface NavItem {
  href: string;
  label: string;
  isActive?: boolean;
  onClick?: React.MouseEventHandler;
}

function initialsOf(title: string): string {
  const words = title.trim().split(/\s+/);
  const initials = words.length > 1 ? words[0][0] + words[1][0] : title.trim().slice(0, 2);
  return initials.toUpperCase();
}

export function Navbar({
  user,
  platformRole = null,
  assignedUnits = [],
  activeUnits = [],
  memberUnitSlug = DEFAULT_LEGACY_UNIT_SLUG,
}: NavbarProps) {
  const pathname = usePathname() || "/";
  const { beginNavigationLoading, endNavigationLoading } = useLoadingOverlay();
  const [isAddProfileOpen, setIsAddProfileOpen] = useState(false);

  // The Matches page ends its own loading message.
  useEffect(() => {
    if (!pathname.includes("/matches")) endNavigationLoading();
  }, [pathname, endNavigationLoading]);

  const [firstSegment = "", section, ...rest] = pathname.toLowerCase().split("/").filter(Boolean);
  /** The bureau whose pages are open, if any. */
  const unitSlug = RESERVED_UNIT_SLUGS.has(firstSegment) ? "" : firstSegment;
  const isSharedProfilePage = unitSlug && section === "profile" && rest.length === 1;
  if (isSharedProfilePage) return null;

  const isHome = !firstSegment;
  const isVmvAdminArea = firstSegment === "vmv-admin";
  const isUnitAdminArea = firstSegment === "unitadmin" || firstSegment === "editunit";

  const role = user && (platformRole ?? normalizeRole(user.role));
  const isVmvAdmin = role === "VMV_ADMIN";
  const isMember = role === "SEEKER";
  const memberPaths = unitPaths(unitSlug || memberUnitSlug);

  const assignedUnitHere = assignedUnits.find(({ slug }) => slug === unitSlug);
  /** The bureau that a UnitAdmin works in; the menu stays on it wherever they are. */
  const adminUnit = role === "UNIT_ADMIN" ? (assignedUnitHere ?? assignedUnits[0]) : undefined;
  const adminPaths = adminUnit && unitPaths(adminUnit.slug);
  const shownUnit =
    adminUnit ??
    (isUnitAdminArea ? assignedUnits[0] : activeUnits.find(({ slug }) => slug === unitSlug));

  const brand = {
    href: "/",
    title: shownUnit?.displayName ?? (unitSlug || PLATFORM_NAME),
    subtitle: "VastMatchesVerse",
  };
  if (isVmvAdminArea) {
    brand.href = "/vmv-admin";
    brand.subtitle = "VMVAdmin Console";
  } else if (isUnitAdminArea) {
    brand.href = "/unitadmin";
    brand.subtitle = "UnitAdmin Workspace";
  } else if (unitSlug) {
    brand.href = unitPaths(unitSlug).home;
    brand.subtitle = PLATFORM_NAME;
  }
  if (role === "UNIT_ADMIN") brand.subtitle = "UnitAdmin Workspace";
  if (adminPaths) brand.href = adminPaths.home;

  const navItems = (): NavItem[] => {
    if (adminPaths) {
      const page = (href: string, label: string, isActive = false): NavItem => ({
        href,
        label,
        isActive: isActive || pathname === href,
        onClick: () => {
          if (pathname !== href) beginNavigationLoading(`Loading ${label}...`);
        },
      });
      return [
        page(adminPaths.home, "Unit Dashboard", pathname === "/unitadmin"),
        page(adminPaths.settings, "Unit Settings", firstSegment === "editunit"),
        {
          href: adminPaths.addProfile,
          label: "Add Profile",
          isActive: pathname === adminPaths.addProfile,
          onClick: onPlainClick(() => setIsAddProfileOpen(true)),
        },
      ];
    }
    if (isHome) {
      if (isVmvAdmin) return [{ href: "/vmv-admin", label: "VMV-Admin-Portal" }];
      return role === "UNIT_ADMIN" ? [{ href: "/unitadmin", label: "Unit-Admin-Portal" }] : [];
    }
    if (isVmvAdminArea && isVmvAdmin) {
      const units = { href: "/vmv-admin", label: "Units", isActive: pathname === "/vmv-admin" };
      const editor = "/vmv-admin/editunit";
      if (pathname === editor) return [units];
      return [units, { href: editor, label: "Add Unit", isActive: pathname.startsWith(editor) }];
    }
    if (isUnitAdminArea) {
      const items = [
        { href: "/unitadmin", label: "UnitAdmin Dashboard", isActive: pathname === "/unitadmin" },
      ];
      const unit = assignedUnits[0];
      if (!unit) return items;
      const { home, feed } = unitPaths(unit.slug);
      return [
        ...items,
        {
          href: `/editunit/${encodeURIComponent(unit.unitId)}`,
          label: "Edit Unit",
          isActive: firstSegment === "editunit",
        },
        { href: home, label: "Unit Home" },
        { href: feed, label: "Public Feed" },
      ];
    }
    const { home, feed } = memberPaths;
    return [
      { href: "/", label: "Units" },
      ...(unitSlug ? [{ href: home, label: "Unit Home", isActive: pathname === home }] : []),
      { href: feed, label: "Public Feed", isActive: pathname === feed },
      ...(role === "UNIT_ADMIN" ? [{ href: "/unitadmin", label: "UnitAdmin" }] : []),
      ...(isVmvAdmin ? [{ href: "/vmv-admin", label: "VMVAdmin" }] : []),
    ];
  };

  return (
    <header className={styles.header}>
      <div
        className={`${styles.container} ${isHome || adminUnit ? styles.unitAdminContainer : ""}`}
      >
        <Link href={brand.href} className={styles.brandLink}>
          <div className={styles.brandLogo} aria-hidden="true">
            {brand.title === PLATFORM_NAME ? "VMV" : initialsOf(brand.title)}
          </div>
          <div className={styles.brandText}>
            <span className={styles.brandTitle}>{brand.title}</span>
            <span className={styles.brandSub}>{brand.subtitle}</span>
          </div>
        </Link>

        <nav className={styles.navLinks} aria-label="Primary navigation">
          {isMember ? (
            <MatchesNavLinks pathname={pathname} href={memberPaths.matches} />
          ) : (
            navItems().map(({ href, label, isActive, onClick }) => (
              <Link
                key={href}
                href={href}
                className={`${styles.navLink} ${isActive ? styles.activeNavLink : ""}`}
                onClick={onClick}
              >
                {label}
              </Link>
            ))
          )}
        </nav>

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
              href={isHome ? "/api/auth/signin" : signInHref(pathname)}
              className={styles.signInButton}
            >
              <ShieldCheck size={16} aria-hidden="true" />
              Sign in with YetVastAuth
            </a>
          )}
        </div>
      </div>
      {user && (
        <AddProfileModal
          open={isAddProfileOpen}
          onClose={() => setIsAddProfileOpen(false)}
          unitSlug={adminUnit?.slug ?? (unitSlug || memberUnitSlug)}
        />
      )}
    </header>
  );
}

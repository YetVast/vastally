"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronDown,
  Heart,
  LogOut,
  Plus,
  Settings,
  ShieldCheck,
  User,
  UserCircle2,
} from "lucide-react";
import { formatRoleLabel, isUnitAdminRole } from "@/lib/auth/role-utils";
import { RESERVED_UNIT_SLUGS } from "@/lib/vmv/slug";
import type { CanonicalVastRole, VastSessionUser } from "@/types/user";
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
}

function initialsFromTitle(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return title.trim().slice(0, 2).toUpperCase() || "VM";
}

export function Navbar({
  user,
  platformRole = null,
  assignedUnits = [],
  activeUnits = [],
}: NavbarProps) {
  const pathname = usePathname() || "/";
  const profileMenuRef = useRef<HTMLDetailsElement>(null);
  const myProfileNavMenuRef = useRef<HTMLDetailsElement>(null);
  const matchesNavMenuRef = useRef<HTMLDetailsElement>(null);
  const isHomeRoute = pathname === "/";

  const closeAllMenus = () => {
    if (profileMenuRef.current) profileMenuRef.current.open = false;
    if (myProfileNavMenuRef.current) myProfileNavMenuRef.current.open = false;
    if (matchesNavMenuRef.current) matchesNavMenuRef.current.open = false;
  };

  useEffect(() => {
    closeAllMenus();
  }, [pathname]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (!(event.target instanceof Node)) return;
      for (const ref of [profileMenuRef, myProfileNavMenuRef, matchesNavMenuRef]) {
        if (ref.current?.open && !ref.current.contains(event.target)) {
          ref.current.open = false;
        }
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeAllMenus();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const segments = pathname.split("/").filter(Boolean);
  const firstSegment = segments[0] ? segments[0].toLowerCase() : "";

  const isVmvRoute = firstSegment === "vmv-admin";
  const isUnitAdminRoute = firstSegment === "unitadmin" || firstSegment === "editunit";
  const isReservedPlatformPath = !firstSegment || RESERVED_UNIT_SLUGS.has(firstSegment);
  const matchedActiveUnit = !isReservedPlatformPath
    ? activeUnits.find((u) => u.slug === firstSegment)
    : undefined;
  const isUnitScopedRoute = Boolean(!isReservedPlatformPath && firstSegment);

  const effectivePlatformRole =
    platformRole ??
    (user
      ? user.role === "VMV_ADMIN"
        ? "VMV_ADMIN"
        : isUnitAdminRole(user.role)
          ? "UNIT_ADMIN"
          : "SEEKER"
      : null);
  const isVmvAdmin = effectivePlatformRole === "VMV_ADMIN";
  const isStrictUnitAdmin = effectivePlatformRole === "UNIT_ADMIN";
  const isSeekerUser = Boolean(user && effectivePlatformRole === "SEEKER");

  const primaryAssignedUnit = assignedUnits[0];
  const assignedUnitOnCurrentRoute = isUnitScopedRoute
    ? assignedUnits.find((u) => u.slug === firstSegment)
    : undefined;
  const activeUnitAdminTarget = isStrictUnitAdmin
    ? assignedUnitOnCurrentRoute || primaryAssignedUnit
    : undefined;

  const canAdminActiveUnit = isUnitScopedRoute
    ? Boolean(
        isVmvAdmin ||
          (matchedActiveUnit && assignedUnits.some((u) => u.unitId === matchedActiveUnit.unitId)) ||
          assignedUnits.some((u) => u.slug === firstSegment)
      )
    : Boolean(isVmvAdmin || (user && isUnitAdminRole(user.role)));

  const activeDisplayUnit =
    (isStrictUnitAdmin ? activeUnitAdminTarget : undefined) ||
    matchedActiveUnit ||
    (isUnitAdminRoute ? primaryAssignedUnit : undefined);

  const brandHref = isStrictUnitAdmin && activeUnitAdminTarget
    ? `/${encodeURIComponent(activeUnitAdminTarget.slug)}`
    : isHomeRoute
      ? "/"
      : isVmvRoute
        ? "/vmv-admin"
        : isUnitAdminRoute
          ? "/unitadmin"
          : isUnitScopedRoute
            ? `/${firstSegment}`
            : "/";
  const brandTitle = isStrictUnitAdmin && activeUnitAdminTarget
    ? activeUnitAdminTarget.displayName
    : isHomeRoute
      ? "VMV – Vast Matches Verse"
      : isVmvRoute
        ? "Vast Matches Verse"
        : activeDisplayUnit
          ? activeDisplayUnit.displayName
          : isUnitScopedRoute
            ? firstSegment
            : "VMV – Vast Matches Verse";
  const brandSub = isStrictUnitAdmin
    ? "UnitAdmin Workspace"
    : isHomeRoute
      ? "Vivaha Maha Vedhika"
      : isVmvRoute
        ? "VMVAdmin Console"
        : isUnitAdminRoute
          ? "UnitAdmin Workspace"
          : isUnitScopedRoute
            ? "VMV Unit"
            : "Yet Vast Solutions";
  const brandInitials = isStrictUnitAdmin && activeUnitAdminTarget
    ? initialsFromTitle(activeUnitAdminTarget.displayName)
    : isHomeRoute
      ? "VMV"
      : isVmvRoute
        ? "VMV"
        : activeDisplayUnit
          ? initialsFromTitle(activeDisplayUnit.displayName)
          : isUnitScopedRoute
            ? initialsFromTitle(firstSegment)
            : "VMV";

  let displayRoleBadge = user ? formatRoleLabel(user.role) : "Seeker";
  let showAdminStyle = Boolean(user && isUnitAdminRole(user.role));
  if (user && isUnitScopedRoute) {
    if (isVmvAdmin) {
      displayRoleBadge = "VMVAdmin";
      showAdminStyle = true;
    } else if (canAdminActiveUnit) {
      displayRoleBadge = "UnitAdmin";
      showAdminStyle = true;
    } else {
      displayRoleBadge = "Seeker";
      showAdminStyle = false;
    }
  } else if (user && effectivePlatformRole) {
    displayRoleBadge = formatRoleLabel(effectivePlatformRole);
    showAdminStyle = isUnitAdminRole(effectivePlatformRole);
  }

  const signInHref =
    pathname && pathname !== "/"
      ? `/api/auth/signin?returnTo=${encodeURIComponent(pathname)}`
      : "/api/auth/signin";

  const unitAdminDashboardHref = activeUnitAdminTarget
    ? `/${encodeURIComponent(activeUnitAdminTarget.slug)}`
    : "/unitadmin";
  const unitAdminSettingsHref = activeUnitAdminTarget
    ? `/${encodeURIComponent(activeUnitAdminTarget.slug)}/settings`
    : "/unitadmin";
  const unitAdminAddProfileHref = activeUnitAdminTarget
    ? `/${encodeURIComponent(activeUnitAdminTarget.slug)}/addprofile`
    : "/addprofile";

  const isUnitAdminDashboardActive = activeUnitAdminTarget
    ? pathname === `/${activeUnitAdminTarget.slug}` || pathname === "/unitadmin"
    : pathname === "/unitadmin";
  const isUnitAdminSettingsActive = activeUnitAdminTarget
    ? pathname === `/${activeUnitAdminTarget.slug}/settings` ||
      pathname.startsWith("/editunit")
    : pathname.startsWith("/editunit");
  const isUnitAdminAddProfileActive = activeUnitAdminTarget
    ? pathname === `/${activeUnitAdminTarget.slug}/addprofile` ||
      pathname === "/addprofile"
    : pathname === "/addprofile";

  // Seeker URLs scoped cleanly to current unit when inside /{unitSlug}, otherwise root routes
  const seekerBase = isUnitScopedRoute ? `/${encodeURIComponent(firstSegment)}` : "";
  const seekerMyProfileHref = `${seekerBase}/profile`;
  const seekerAddProfileHref = `${seekerBase}/addprofile`;
  const seekerSettingsHref = `${seekerBase}/settings`;
  const seekerMatchesBaseHref = `${seekerBase}/matches`;

  const isSeekerMyProfileActive =
    pathname === seekerMyProfileHref ||
    pathname === `${seekerBase}/addprofile` ||
    pathname === `${seekerBase}/settings` ||
    pathname.includes("/editBioData/");
  const isSeekerMatchesActive = pathname.startsWith(seekerMatchesBaseHref);

  const useCenteredGrid = isHomeRoute || (isStrictUnitAdmin && Boolean(activeUnitAdminTarget));

  return (
    <header className={styles.header}>
      <div
        className={`${styles.container} ${
          useCenteredGrid ? styles.unitAdminContainer : ""
        }`}
      >
        <Link href={brandHref} className={styles.brandLink}>
          <div className={styles.brandLogo} aria-hidden="true">
            {brandInitials}
          </div>
          <div className={styles.brandText}>
            <span className={styles.brandTitle}>{brandTitle}</span>
            <span className={styles.brandSub}>{brandSub}</span>
          </div>
        </Link>

        <nav className={styles.navLinks} aria-label="Primary navigation">
          {isStrictUnitAdmin && activeUnitAdminTarget ? (
            <>
              <Link
                href={unitAdminDashboardHref}
                className={`${styles.navLink} ${isUnitAdminDashboardActive ? styles.activeNavLink : ""}`}
              >
                Unit Dashboard
              </Link>
              <Link
                href={unitAdminSettingsHref}
                className={`${styles.navLink} ${isUnitAdminSettingsActive ? styles.activeNavLink : ""}`}
              >
                Unit Settings
              </Link>
              <Link
                href={unitAdminAddProfileHref}
                className={`${styles.navLink} ${isUnitAdminAddProfileActive ? styles.activeNavLink : ""}`}
              >
                Add Profile
              </Link>
            </>
          ) : isSeekerUser ? (
            <>
              {/* Section 1: MY PROFILE (direct link + dropdown with Add Profile & Account Settings) */}
              <div className={styles.seekerSplitNavGroup}>
                <Link
                  href={seekerMyProfileHref}
                  aria-label="My Profile"
                  title="My Profile"
                  className={`${styles.navLink} ${styles.seekerSplitMainLink} ${
                    isSeekerMyProfileActive ? styles.activeNavLink : ""
                  }`}
                >
                  <UserCircle2 size={16} aria-hidden="true" />
                  <span className={styles.navTextLabel}>
                    My<span className={styles.navSecondWord}> Profile</span>
                  </span>
                </Link>
                <details
                  ref={myProfileNavMenuRef}
                  className={styles.seekerDropdown}
                  onToggle={(e) => {
                    if ((e.currentTarget as HTMLDetailsElement).open && matchesNavMenuRef.current) {
                      matchesNavMenuRef.current.open = false;
                    }
                  }}
                >
                  <summary
                    className={`${styles.seekerSplitToggle} ${
                      isSeekerMyProfileActive ? styles.activeNavLink : ""
                    }`}
                    aria-label="My Profile menu"
                    title="My Profile options"
                  >
                    <ChevronDown size={14} className={styles.profileChevron} aria-hidden="true" />
                  </summary>
                  <div
                    className={styles.seekerDropdownPanel}
                    role="menu"
                    aria-label="My Profile options"
                  >
                    <Link
                      href={seekerAddProfileHref}
                      role="menuitem"
                      className={styles.profileMenuItem}
                      onClick={closeAllMenus}
                    >
                      <Plus size={15} aria-hidden="true" />
                      <span>Add Profile</span>
                    </Link>
                    <Link
                      href={seekerSettingsHref}
                      role="menuitem"
                      className={styles.profileMenuItem}
                      onClick={closeAllMenus}
                    >
                      <Settings size={15} aria-hidden="true" />
                      <span>Account Settings</span>
                    </Link>
                  </div>
                </details>
              </div>

              {/* Section 2: MATCHES (dropdown with exact 5 options) */}
              <details
                ref={matchesNavMenuRef}
                className={styles.seekerDropdown}
                onToggle={(e) => {
                  if ((e.currentTarget as HTMLDetailsElement).open && myProfileNavMenuRef.current) {
                    myProfileNavMenuRef.current.open = false;
                  }
                }}
              >
                <summary
                  className={`${styles.navLink} ${styles.seekerSummaryLink} ${
                    isSeekerMatchesActive ? styles.activeNavLink : ""
                  }`}
                  aria-label="Matches"
                  title="Matches"
                >
                  <Heart size={16} aria-hidden="true" />
                  <span className={styles.navTextLabel}>Matches</span>
                  <ChevronDown size={14} className={styles.profileChevron} aria-hidden="true" />
                </summary>
                <div
                  className={styles.seekerDropdownPanel}
                  role="menu"
                  aria-label="Matches options"
                >
                  <Link
                    href={`${seekerMatchesBaseHref}?tab=open`}
                    role="menuitem"
                    className={styles.profileMenuItem}
                    onClick={closeAllMenus}
                  >
                    <span>Open Matches</span>
                  </Link>
                  <Link
                    href={`${seekerMatchesBaseHref}?tab=received`}
                    role="menuitem"
                    className={styles.profileMenuItem}
                    onClick={closeAllMenus}
                  >
                    <span>Received Interest</span>
                  </Link>
                  <Link
                    href={`${seekerMatchesBaseHref}?tab=contacted`}
                    role="menuitem"
                    className={styles.profileMenuItem}
                    onClick={closeAllMenus}
                  >
                    <span>Contacted</span>
                  </Link>
                  <Link
                    href={`${seekerMatchesBaseHref}?tab=sent`}
                    role="menuitem"
                    className={styles.profileMenuItem}
                    onClick={closeAllMenus}
                  >
                    <span>Sent Interest</span>
                  </Link>
                  <Link
                    href={`${seekerMatchesBaseHref}?tab=saved`}
                    role="menuitem"
                    className={styles.profileMenuItem}
                    onClick={closeAllMenus}
                  >
                    <span>Saved Matches</span>
                  </Link>
                </div>
              </details>
            </>
          ) : isHomeRoute ? (
            user ? (
              effectivePlatformRole === "VMV_ADMIN" ? (
                <Link href="/vmv-admin" className={styles.navLink}>
                  VMV-Admin-Portal
                </Link>
              ) : effectivePlatformRole === "UNIT_ADMIN" ? (
                <Link href="/unitadmin" className={styles.navLink}>
                  Unit-Admin-Portal
                </Link>
              ) : null
            ) : null
          ) : isVmvRoute && isVmvAdmin ? (
            <>
              <Link
                href="/vmv-admin"
                className={`${styles.navLink} ${pathname === "/vmv-admin" ? styles.activeNavLink : ""}`}
              >
                Units
              </Link>
              {pathname !== "/vmv-admin/editunit" && (
                <Link
                  href="/vmv-admin/editunit"
                  className={`${styles.navLink} ${pathname.startsWith("/vmv-admin/editunit") ? styles.activeNavLink : ""}`}
                >
                  Add Unit
                </Link>
              )}
            </>
          ) : isUnitAdminRoute ? (
            <>
              <Link
                href="/unitadmin"
                className={`${styles.navLink} ${pathname === "/unitadmin" ? styles.activeNavLink : ""}`}
              >
                UnitAdmin Dashboard
              </Link>
              {primaryAssignedUnit && (
                <>
                  <Link
                    href={`/editunit/${encodeURIComponent(primaryAssignedUnit.unitId)}`}
                    className={`${styles.navLink} ${pathname.startsWith("/editunit") ? styles.activeNavLink : ""}`}
                  >
                    Edit Unit
                  </Link>
                  <Link
                    href={`/${encodeURIComponent(primaryAssignedUnit.slug)}`}
                    className={styles.navLink}
                  >
                    Unit Home
                  </Link>
                  <Link
                    href={`/${encodeURIComponent(primaryAssignedUnit.slug)}/feed`}
                    className={styles.navLink}
                  >
                    Public Feed
                  </Link>
                </>
              )}
            </>
          ) : isUnitScopedRoute ? (
            <>
              <Link href="/" className={styles.navLink}>
                Units
              </Link>
              <Link
                href={`/${firstSegment}`}
                className={`${styles.navLink} ${pathname === `/${firstSegment}` ? styles.activeNavLink : ""}`}
              >
                Unit Home
              </Link>
              <Link
                href={`/${firstSegment}/feed`}
                className={`${styles.navLink} ${pathname === `/${firstSegment}/feed` ? styles.activeNavLink : ""}`}
              >
                Public Feed
              </Link>
              {canAdminActiveUnit && !isVmvAdmin && (
                <Link href="/unitadmin" className={styles.navLink}>
                  UnitAdmin
                </Link>
              )}
              {isVmvAdmin && (
                <Link href="/vmv-admin" className={styles.navLink}>
                  VMVAdmin
                </Link>
              )}
            </>
          ) : (
            <>
              <Link
                href="/"
                className={`${styles.navLink} ${pathname === "/" ? styles.activeNavLink : ""}`}
              >
                My Profile
              </Link>
              <Link
                href="/feed"
                className={`${styles.navLink} ${pathname === "/feed" ? styles.activeNavLink : ""}`}
              >
                Public Feed
              </Link>
              {primaryAssignedUnit && !isVmvAdmin && (
                <Link href="/unitadmin" className={styles.navLink}>
                  UnitAdmin ({primaryAssignedUnit.displayName})
                </Link>
              )}
              {!primaryAssignedUnit && canAdminActiveUnit && !isVmvAdmin && (
                <Link href="/unitadmin" className={styles.navLink}>
                  UnitAdmin
                </Link>
              )}
              {isVmvAdmin && (
                <Link
                  href="/vmv-admin"
                  className={`${styles.navLink} ${pathname.startsWith("/vmv-admin") ? styles.activeNavLink : ""}`}
                >
                  VMVAdmin
                </Link>
              )}
            </>
          )}
        </nav>

        <div className={styles.authControls}>
          {user ? (
            <details ref={profileMenuRef} className={styles.profileMenu}>
              <summary className={styles.userBadge} aria-label="Account menu">
                {showAdminStyle ? (
                  <ShieldCheck size={16} color="var(--primary)" aria-hidden="true" />
                ) : (
                  <User size={16} aria-hidden="true" />
                )}
                <span className={styles.accountNameText}>
                  {user.displayName || user.email || user.yvUserId}
                </span>
                <span
                  className={`${styles.roleTag} ${
                    showAdminStyle ? styles.roleAdmin : styles.roleSeeker
                  }`}
                >
                  {displayRoleBadge}
                </span>
                <ChevronDown size={14} className={styles.profileChevron} aria-hidden="true" />
              </summary>
              <div className={styles.profileDropdown} role="menu" aria-label="User profile menu">
                <div className={styles.profileHeader}>
                  <span className={styles.profileName}>
                    {user.displayName || user.email || user.yvUserId}
                  </span>
                  {user.email ? (
                    <span className={styles.profileEmail}>{user.email}</span>
                  ) : null}
                </div>
                <div className={styles.profileDivider} role="separator" />
                <Link
                  href="/yetvastauth"
                  role="menuitem"
                  aria-current={pathname === "/yetvastauth" ? "page" : undefined}
                  className={`${styles.profileMenuItem} ${
                    pathname === "/yetvastauth" ? styles.profileMenuItemActive : ""
                  }`}
                  onClick={closeAllMenus}
                >
                  <ShieldCheck size={15} aria-hidden="true" />
                  <span>Yet Vast Auth</span>
                </Link>
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a
                  href="/api/auth/signout"
                  role="menuitem"
                  className={`${styles.profileMenuItem} ${styles.profileSignOutItem}`}
                >
                  <LogOut size={15} aria-hidden="true" />
                  <span>Sign Out</span>
                </a>
              </div>
            </details>
          ) : (
            <a href={signInHref} className={styles.signInButton}>
              <ShieldCheck size={16} aria-hidden="true" />
              Sign in with YetVastAuth
            </a>
          )}
        </div>
      </div>
    </header>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck, User } from "lucide-react";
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
  if (pathname === "/") {
    return null;
  }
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
  const primaryAssignedUnit = assignedUnits[0];

  const canAdminActiveUnit = isUnitScopedRoute
    ? Boolean(
        isVmvAdmin ||
          (matchedActiveUnit && assignedUnits.some((u) => u.unitId === matchedActiveUnit.unitId)) ||
          assignedUnits.some((u) => u.slug === firstSegment)
      )
    : Boolean(isVmvAdmin || (user && isUnitAdminRole(user.role)));

  const activeDisplayUnit = matchedActiveUnit || (isUnitAdminRoute ? primaryAssignedUnit : undefined);

  const brandHref = isVmvRoute
    ? "/vmv-admin"
    : isUnitAdminRoute
      ? "/unitadmin"
      : isUnitScopedRoute
        ? `/${firstSegment}`
        : "/";
  const brandTitle = isVmvRoute
    ? "VastMatchesVerse"
    : activeDisplayUnit
      ? activeDisplayUnit.displayName
      : isUnitScopedRoute
        ? firstSegment
        : "VastMatchesVerse";
  const brandSub = isVmvRoute
    ? "VMVAdmin Console"
    : isUnitAdminRoute
      ? "UnitAdmin Workspace"
      : isUnitScopedRoute
        ? "VastMatchesVerse Unit"
        : "Yet Vast Solutions";
  const brandInitials = isVmvRoute
    ? "VM"
    : activeDisplayUnit
      ? initialsFromTitle(activeDisplayUnit.displayName)
      : isUnitScopedRoute
        ? initialsFromTitle(firstSegment)
        : "VM";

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

  return (
    <header className={styles.header}>
      <div className={styles.container}>
        <Link href={brandHref} className={styles.brandLink}>
          <div className={styles.brandLogo}>{brandInitials}</div>
          <div className={styles.brandText}>
            <span className={styles.brandTitle}>{brandTitle}</span>
            <span className={styles.brandSub}>{brandSub}</span>
          </div>
        </Link>

        <nav className={styles.navLinks}>
          {isVmvRoute && isVmvAdmin ? (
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
              {user && (
                <Link
                  href={`/${firstSegment}/addprofile`}
                  className={`${styles.navLink} ${pathname === `/${firstSegment}/addprofile` ? styles.activeNavLink : ""}`}
                >
                  Add Profile
                </Link>
              )}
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

              {user && (
                <Link
                  href="/addprofile"
                  className={`${styles.navLink} ${pathname === "/addprofile" ? styles.activeNavLink : ""}`}
                >
                  Add Profile
                </Link>
              )}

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
            <>
              <div className={styles.userBadge}>
                {showAdminStyle ? (
                  <ShieldCheck size={16} color="var(--primary)" />
                ) : (
                  <User size={16} />
                )}
                <span>{user.displayName || user.email || user.yvUserId}</span>
                <span
                  className={`${styles.roleTag} ${
                    showAdminStyle ? styles.roleAdmin : styles.roleSeeker
                  }`}
                >
                  {displayRoleBadge}
                </span>
              </div>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/api/auth/signout" className={styles.signOutButton}>
                Sign Out
              </a>
            </>
          ) : (
            <a href={signInHref} className={styles.signInButton}>
              <svg width="18" height="18" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              Sign In with Google
            </a>
          )}
        </div>
      </div>
    </header>
  );
}

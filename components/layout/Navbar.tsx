"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bookmark,
  ChevronDown,
  EyeOff,
  Heart,
  LogOut,
  PhoneCall,
  Plus,
  Settings,
  ShieldCheck,
  User,
  UserCircle2,
} from "lucide-react";
import { AddProfileModal } from "@/components/add-profile/AddProfileModal";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { formatRoleLabel, isUnitAdminRole } from "@/lib/auth/role-utils";
import { RESERVED_UNIT_SLUGS } from "@/lib/vmv/slug";
import type { CanonicalVastRole, VastSessionUser } from "@/types/user";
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
}

function readTabFromLocationSearch(): string | null {
  if (typeof window === "undefined") return null;
  const tab = new URLSearchParams(window.location.search).get("tab");
  return tab ? tab.trim().toLowerCase() : null;
}

function SeekerPrimaryNavLinks({
  pathname,
  seekerMatchesBaseHref,
}: {
  pathname: string;
  seekerMatchesBaseHref: string;
}) {
  const { beginNavigationLoading } = useLoadingOverlay();
  const [clientTab, setClientTab] = useState<string | null>(null);

  useEffect(() => {
    setClientTab(readTabFromLocationSearch());
    const onTabChange = (event: Event) => {
      const custom = event as CustomEvent<{ tab?: string }>;
      setClientTab(custom.detail?.tab ? custom.detail.tab.toLowerCase() : readTabFromLocationSearch());
    };
    const onPopState = () => setClientTab(readTabFromLocationSearch());
    window.addEventListener("vmv:matches-tab-change", onTabChange);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("vmv:matches-tab-change", onTabChange);
      window.removeEventListener("popstate", onPopState);
    };
  }, [pathname]);

  const isOnMatchesRoute = pathname.startsWith(seekerMatchesBaseHref);
  const lowerPath = pathname.toLowerCase();
  const pathSection = lowerPath.endsWith("/matches/contacted")
    ? "contacted"
    : lowerPath.endsWith("/matches/saved")
      ? "saved"
      : lowerPath.endsWith("/matches/hidden")
        ? "hidden"
        : lowerPath.endsWith("/matches/received")
          ? "received"
          : lowerPath.endsWith("/matches/sent")
            ? "sent"
            : null;
  const activeMatchesTab = isOnMatchesRoute
    ? (clientTab || pathSection || "open").toLowerCase()
    : null;

  const isContactedActive = activeMatchesTab === "contacted";
  const isSavedActive = activeMatchesTab === "saved";
  const isHiddenActive = activeMatchesTab === "hidden";
  const isMatchesActive =
    isOnMatchesRoute && !isContactedActive && !isSavedActive && !isHiddenActive;

  const handleNavTabClick = (targetTab: string, label: string) => {
    const switching = !isOnMatchesRoute || activeMatchesTab !== targetTab;
    setClientTab(targetTab);
    if (switching) {
      // Activate loading overlay synchronously on click before route fetch starts
      beginNavigationLoading(`Loading ${label}...`);
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("vmv:matches-tab-starting", {
            detail: { tab: targetTab, label },
          })
        );
      }
    }
  };

  return (
    <>
      <Link
        href={`${seekerMatchesBaseHref}?tab=open`}
        aria-label="Matches"
        aria-current={isMatchesActive ? "page" : undefined}
        title="Matches"
        className={`${styles.navLink} ${isMatchesActive ? styles.activeNavLink : ""}`}
        onClick={() => handleNavTabClick("open", "Matches")}
      >
        <Heart size={16} aria-hidden="true" />
        <span className={styles.navTextLabel}>Matches</span>
      </Link>
      <span className={styles.seekerNavDivider} aria-hidden="true" />
      <Link
        href={`${seekerMatchesBaseHref}?tab=contacted`}
        aria-label="Contacted"
        aria-current={isContactedActive ? "page" : undefined}
        title="Contacted"
        className={`${styles.navLink} ${isContactedActive ? styles.activeNavLink : ""}`}
        onClick={() => handleNavTabClick("contacted", "Contacted Profiles")}
      >
        <PhoneCall size={16} aria-hidden="true" />
        <span className={styles.navTextLabel}>Contacted</span>
      </Link>
      <span className={styles.seekerNavDivider} aria-hidden="true" />
      <Link
        href={`${seekerMatchesBaseHref}?tab=saved`}
        aria-label="Saved"
        aria-current={isSavedActive ? "page" : undefined}
        title="Saved"
        className={`${styles.navLink} ${isSavedActive ? styles.activeNavLink : ""}`}
        onClick={() => handleNavTabClick("saved", "Saved Profiles")}
      >
        <Bookmark size={16} aria-hidden="true" />
        <span className={styles.navTextLabel}>Saved</span>
      </Link>
      <span className={styles.seekerNavDivider} aria-hidden="true" />
      <Link
        href={`${seekerMatchesBaseHref}?tab=hidden`}
        aria-label="Hidden Profiles"
        aria-current={isHiddenActive ? "page" : undefined}
        title="Hidden Profiles"
        className={`${styles.navLink} ${isHiddenActive ? styles.activeNavLink : ""}`}
        onClick={() => handleNavTabClick("hidden", "Hidden Profiles")}
      >
        <EyeOff size={16} aria-hidden="true" />
        <span className={styles.navTextLabel}>
          Hidden<span className={styles.navSecondWord}> Profiles</span>
        </span>
      </Link>
    </>
  );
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
  const { beginNavigationLoading, endNavigationLoading } = useLoadingOverlay();
  const profileMenuRef = useRef<HTMLDetailsElement>(null);
  const [addProfileModalOpen, setAddProfileModalOpen] = useState(false);
  const isHomeRoute = pathname === "/";

  const closeAllMenus = () => {
    if (profileMenuRef.current) profileMenuRef.current.open = false;
  };

  useEffect(() => {
    closeAllMenus();
    // Clear navigation loading overlay once non-Matches route commits
    if (!pathname.includes("/matches")) {
      endNavigationLoading();
    }
  }, [pathname, endNavigationLoading]);

  const handleRouteLinkClick = (targetHref: string, message: string) => {
    closeAllMenus();
    const targetPath = targetHref.split("?")[0] || "/";
    if (pathname !== targetPath) {
      beginNavigationLoading(message);
    }
  };

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (!(event.target instanceof Node)) return;
      if (profileMenuRef.current?.open && !profileMenuRef.current.contains(event.target)) {
        profileMenuRef.current.open = false;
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
  const isSharedProfileRoute =
    segments.length === 3 &&
    segments[1]?.toLowerCase() === "profile" &&
    (!isReservedPlatformPath || firstSegment === "vastalliance");

  if (isSharedProfileRoute) {
    return null;
  }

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
      ? "Vivaha Maha Vedika"
      : isVmvRoute
        ? "Vivaha Maha Vedika"
        : activeDisplayUnit
          ? activeDisplayUnit.displayName
          : isUnitScopedRoute
            ? firstSegment
            : "Vivaha Maha Vedika";
  const brandSub = isStrictUnitAdmin
    ? "UnitAdmin Workspace"
    : isHomeRoute
      ? "VastMatchesVerse"
      : isVmvRoute
        ? "VMVAdmin Console"
        : isUnitAdminRoute
          ? "UnitAdmin Workspace"
          : isUnitScopedRoute
            ? "Vivaha Maha Vedika"
            : "VastMatchesVerse";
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

  const modalUnitBasePath =
    isStrictUnitAdmin && activeUnitAdminTarget
      ? `/${encodeURIComponent(activeUnitAdminTarget.slug)}`
      : isUnitScopedRoute
        ? `/${encodeURIComponent(firstSegment)}`
        : "";
  const modalApiBasePath =
    isStrictUnitAdmin && activeUnitAdminTarget
      ? `/api/units/${encodeURIComponent(activeUnitAdminTarget.slug)}`
      : isUnitScopedRoute
        ? `/api/units/${encodeURIComponent(firstSegment)}`
        : "/api";
  const modalAddProfileHref = isStrictUnitAdmin
    ? unitAdminAddProfileHref
    : seekerAddProfileHref;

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
                onClick={() => handleRouteLinkClick(unitAdminDashboardHref, "Loading Unit Dashboard...")}
              >
                Unit Dashboard
              </Link>
              <Link
                href={unitAdminSettingsHref}
                className={`${styles.navLink} ${isUnitAdminSettingsActive ? styles.activeNavLink : ""}`}
                onClick={() => handleRouteLinkClick(unitAdminSettingsHref, "Loading Unit Settings...")}
              >
                Unit Settings
              </Link>
              <Link
                href={unitAdminAddProfileHref}
                className={`${styles.navLink} ${isUnitAdminAddProfileActive ? styles.activeNavLink : ""}`}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  closeAllMenus();
                  setAddProfileModalOpen(true);
                }}
              >
                Add Profile
              </Link>
            </>
          ) : isSeekerUser ? (
            <SeekerPrimaryNavLinks
              pathname={pathname}
              seekerMatchesBaseHref={seekerMatchesBaseHref}
            />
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
          <ThemeToggle />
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
                {isSeekerUser && (
                  <>
                    <Link
                      href={seekerMyProfileHref}
                      role="menuitem"
                      aria-current={pathname === seekerMyProfileHref ? "page" : undefined}
                      className={`${styles.profileMenuItem} ${
                        pathname === seekerMyProfileHref ? styles.profileMenuItemActive : ""
                      }`}
                      onClick={closeAllMenus}
                    >
                      <UserCircle2 size={15} aria-hidden="true" />
                      <span>My Profile</span>
                    </Link>
                    <Link
                      href={seekerAddProfileHref}
                      role="menuitem"
                      aria-current={pathname === seekerAddProfileHref ? "page" : undefined}
                      className={`${styles.profileMenuItem} ${
                        pathname === seekerAddProfileHref ? styles.profileMenuItemActive : ""
                      }`}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        closeAllMenus();
                        setAddProfileModalOpen(true);
                      }}
                    >
                      <Plus size={15} aria-hidden="true" />
                      <span>Add Profile</span>
                    </Link>
                    <Link
                      href={seekerSettingsHref}
                      role="menuitem"
                      aria-current={pathname === seekerSettingsHref ? "page" : undefined}
                      className={`${styles.profileMenuItem} ${
                        pathname === seekerSettingsHref ? styles.profileMenuItemActive : ""
                      }`}
                      onClick={closeAllMenus}
                    >
                      <Settings size={15} aria-hidden="true" />
                      <span>Account Settings</span>
                    </Link>
                    <div className={styles.profileDivider} role="separator" />
                  </>
                )}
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
      {user && (
        <AddProfileModal
          open={addProfileModalOpen}
          onClose={() => setAddProfileModalOpen(false)}
          apiBasePath={modalApiBasePath}
          unitBasePath={modalUnitBasePath}
          addProfileHref={modalAddProfileHref}
        />
      )}
    </header>
  );
}

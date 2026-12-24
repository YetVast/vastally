"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  FlaskConical,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  X,
} from "lucide-react";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { SeekerProfileView } from "@/components/seeker/SeekerProfileView";
import type {
  UnifiedAdminProfileCounts,
  UnifiedAdminProfileDto,
} from "@/services/admin-profiles.service";
import type { AdminStats, ProfileRecord, ProfileStatus } from "@/types/profile";
import type { VastSessionUser } from "@/types/user";
import styles from "./AdminDashboard.module.css";

interface AdminDashboardProps {
  currentUser: VastSessionUser;
  initialStats?: AdminStats | null;
  testDataEnabled?: boolean;
  unitSlug?: string;
  unitDisplayName?: string;
  apiBasePath?: string;
  unitBasePath?: string;
  settingsHref?: string;
  addProfileHref?: string;
  testHrefBase?: string;
}

const STATUS_BADGE_LABELS: Record<ProfileStatus, string> = {
  UNVERIFIED: "Unverified",
  VERIFIED: "Verified",
  IGNORED: "Ignored",
};

export function AdminDashboard({
  currentUser,
  initialStats,
  testDataEnabled = false,
  unitSlug,
  unitDisplayName,
  apiBasePath,
  unitBasePath,
  settingsHref,
  addProfileHref,
  testHrefBase,
}: AdminDashboardProps) {
  const resolvedApiBase =
    apiBasePath ?? (unitSlug ? `/api/units/${encodeURIComponent(unitSlug)}` : "/api");
  const resolvedUnitBase = unitBasePath ?? (unitSlug ? `/${unitSlug}` : "");
  const resolvedDisplayName = unitDisplayName || "VMV Unit";
  const resolvedSettingsHref =
    settingsHref ?? `/editunit/${encodeURIComponent(unitSlug || "vastalliance")}`;
  const resolvedAddProfileHref =
    addProfileHref ?? (unitSlug ? `/${unitSlug}/addprofile` : "/addprofile");
  const resolvedTestHrefBase = testHrefBase ?? "/unitadmin/test";

  const [counts, setCounts] = useState<UnifiedAdminProfileCounts>({
    totalProfiles: initialStats?.totalProfiles ?? 0,
    pendingProfiles: initialStats?.pendingProfiles ?? 0,
    verifiedProfiles: initialStats?.verifiedProfiles ?? 0,
    ignoredProfiles: initialStats?.ignoredProfiles ?? 0,
  });

  // Default filter selection: Total Profiles ("")
  const [statusFilter, setStatusFilter] = useState<ProfileStatus | "">("");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [profiles, setProfiles] = useState<UnifiedAdminProfileDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Shared Profile View modal & legacy edit modal
  const [selectedProfile, setSelectedProfile] = useState<UnifiedAdminProfileDto | null>(
    null
  );
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [modalFeedback, setModalFeedback] = useState("");
  const [modalError, setModalError] = useState("");
  const [editingLegacyProfile, setEditingLegacyProfile] = useState<ProfileRecord | null>(
    null
  );

  const fetchUnifiedProfiles = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      params.set("page", String(page));
      params.set("limit", "10");

      const res = await fetch(
        `${resolvedApiBase}/admin/unified-profiles?${params.toString()}`,
        { cache: "no-store" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to load profiles.");
      }

      setProfiles(data.profiles || []);
      if (data.counts) {
        setCounts(data.counts);
      }
      setTotalCount(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
    } catch (err) {
      setError((err as Error).message || "Failed to load profiles.");
    } finally {
      setLoading(false);
    }
  }, [resolvedApiBase, statusFilter, searchQuery, page]);

  useEffect(() => {
    fetchUnifiedProfiles();
  }, [fetchUnifiedProfiles]);

  useEffect(() => {
    if (!selectedProfile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedProfile(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selectedProfile]);

  const handleSelectCountCard = (nextStatus: ProfileStatus | "") => {
    setStatusFilter(nextStatus);
    setPage(1);
  };

  const handleOpenRow = (profile: UnifiedAdminProfileDto) => {
    setModalFeedback("");
    setModalError("");
    setSelectedProfile(profile);
  };

  const handleStatusChange = async (nextStatus: ProfileStatus) => {
    if (!selectedProfile || updatingStatus || nextStatus === selectedProfile.status) {
      return;
    }
    setUpdatingStatus(true);
    setModalFeedback("");
    setModalError("");
    try {
      const res = await fetch(
        `${resolvedApiBase}/admin/unified-profiles/${encodeURIComponent(selectedProfile.profileId)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.profile) {
        throw new Error(data?.error || "Status update failed.");
      }

      const updated: UnifiedAdminProfileDto = data.profile;
      setSelectedProfile(updated);
      if (data.counts) {
        setCounts(data.counts);
      }
      setModalFeedback(`Status updated to ${STATUS_BADGE_LABELS[updated.status]}.`);
      await fetchUnifiedProfiles();
    } catch (err) {
      setModalError((err as Error).message || "Status update failed.");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const statCards: Array<{
    key: ProfileStatus | "";
    label: string;
    value: number;
    valueClass?: string;
  }> = [
    { key: "", label: "Total Profiles", value: counts.totalProfiles },
    {
      key: "UNVERIFIED",
      label: "Unverified",
      value: counts.pendingProfiles,
      valueClass: styles.statValuePending,
    },
    {
      key: "VERIFIED",
      label: "Verified",
      value: counts.verifiedProfiles,
      valueClass: styles.statValueVerified,
    },
    {
      key: "IGNORED",
      label: "Ignored",
      value: counts.ignoredProfiles,
      valueClass: styles.statValueIgnored,
    },
  ];

  const getStatusBadgeClass = (status: ProfileStatus) => {
    if (status === "VERIFIED") return styles.badgeVerified;
    if (status === "IGNORED") return styles.badgeIgnored;
    return styles.badgePending;
  };

  return (
    <div className={styles.dashboardContainer}>
      {/* Compact Header */}
      <div className={styles.headerArea}>
        <div className={styles.titleArea}>
          <h1>{resolvedDisplayName} — UnitAdmin Dashboard</h1>
        </div>

        <div className={styles.headerActions}>
          <Link href={resolvedSettingsHref} className={styles.editUnitButton}>
            <Settings size={15} aria-hidden="true" />
            Edit VMV Unit
          </Link>
          <Link href={resolvedAddProfileHref} className={styles.addProfileButton}>
            <Plus size={16} aria-hidden="true" />
            Add Profile (UnitAdmin)
          </Link>
        </div>
      </div>

      {/* 4 Clickable Count Cards (Total Profiles selected by default) */}
      <div className={styles.statsGrid} role="group" aria-label="Filter profiles by status">
        {statCards.map((card) => {
          const isSelected = statusFilter === card.key;
          return (
            <button
              key={card.label}
              type="button"
              aria-pressed={isSelected}
              data-testid={`admin-count-card-${card.key || "ALL"}`}
              className={`${styles.statCardButton} ${
                isSelected ? styles.statCardActive : ""
              }`}
              onClick={() => handleSelectCountCard(card.key)}
            >
              <span className={`${styles.statValue} ${card.valueClass || ""}`}>
                {card.value}
              </span>
              <span className={styles.statLabel}>{card.label}</span>
            </button>
          );
        })}
      </div>

      {/* Search & Utility Toolbar */}
      <div className={styles.toolbar}>
        <div className={styles.searchBox}>
          <Search size={17} color="var(--muted-foreground)" aria-hidden="true" />
          <input
            type="text"
            className={styles.searchInput}
            placeholder="Search by profile name, type, or owner..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <div className={styles.toolbarRight}>
          <span className={styles.resultCountPill} data-testid="admin-result-count">
            {totalCount} result{totalCount === 1 ? "" : "s"}
          </span>
          <button
            type="button"
            className={styles.iconBtn}
            title="Refresh profiles"
            aria-label="Refresh profiles"
            onClick={fetchUnifiedProfiles}
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>
          {testDataEnabled && (
            <Link
              href={`${resolvedTestHrefBase}${resolvedTestHrefBase.includes("?") ? "&" : "?"}module=profiles`}
              className={styles.iconBtn}
            >
              <FlaskConical size={14} aria-hidden="true" />
              Test Data
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          {error}
        </div>
      )}

      {/* Unified Seekers / Profiles Table (NO Seeker ID column, Actions replaced by Status) */}
      <div className={styles.tableContainer}>
        <table className={styles.table} data-testid="unitadmin-unified-table">
          <thead>
            <tr>
              <th>Profile Name</th>
              <th>Profile Type</th>
              <th>Date of Birth</th>
              <th>Owner</th>
              <th>Created By</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} style={{ textAlign: "center", padding: "2rem" }}>
                  Loading profiles...
                </td>
              </tr>
            ) : profiles.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: "center", padding: "2.25rem" }}>
                  No profiles found matching your criteria.
                </td>
              </tr>
            ) : (
              profiles.map((p) => (
                <tr
                  key={p.profileId}
                  className={styles.clickableRow}
                  tabIndex={0}
                  role="button"
                  aria-label={`View profile for ${p.profileName}`}
                  onClick={() => handleOpenRow(p)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleOpenRow(p);
                    }
                  }}
                >
                  <td className={styles.nameCell}>{p.profileName}</td>
                  <td>
                    <span className={styles.typePill}>{p.profileType}</span>
                  </td>
                  <td className={styles.dobCell}>{p.dateOfBirthDisplay}</td>
                  <td className={styles.ownerCell}>{p.ownerDisplay}</td>
                  <td>{p.createdByLabel}</td>
                  <td>
                    <span className={`${styles.badge} ${getStatusBadgeClass(p.status)}`}>
                      {STATUS_BADGE_LABELS[p.status]}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className={styles.pagination}>
        <span className={styles.pageInfo}>
          Showing {profiles.length} of {totalCount} profiles (Page {page} of {totalPages})
        </span>
        <div className={styles.pageControls}>
          <button
            type="button"
            className={styles.pageBtn}
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </button>
          <button
            type="button"
            className={styles.pageBtn}
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next
          </button>
        </div>
      </div>

      {/* Shared Profile View Modal (reuses SeekerProfileView!) */}
      {selectedProfile && (
        <div
          className={styles.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-label={`Profile view for ${selectedProfile.profileName}`}
          data-testid="unitadmin-profile-modal"
          onClick={() => setSelectedProfile(null)}
        >
          <div
            className={styles.sharedModalContent}
            onClick={(e) => e.stopPropagation()}
          >
            <SeekerProfileView
              profile={selectedProfile.cardDto}
              showProfileTypeBadge={true}
              actions={
                <>
                  {selectedProfile.sourceCollection === "seekers" ? (
                    <Link
                      href={`${resolvedUnitBase}/editBioData/${encodeURIComponent(selectedProfile.profileId)}`}
                      className={styles.modalEditBtn}
                    >
                      <Pencil size={14} aria-hidden="true" />
                      Edit Profile
                    </Link>
                  ) : selectedProfile.legacyProfile ? (
                    <button
                      type="button"
                      className={styles.modalEditBtn}
                      onClick={() => {
                        setEditingLegacyProfile(selectedProfile.legacyProfile || null);
                        setSelectedProfile(null);
                      }}
                    >
                      <Pencil size={14} aria-hidden="true" />
                      Edit Profile
                    </button>
                  ) : null}

                  <div className={styles.statusDropdownWrap}>
                    <label
                      htmlFor="admin-modal-status-select"
                      className={styles.statusDropdownLabel}
                    >
                      Status:
                    </label>
                    <select
                      id="admin-modal-status-select"
                      className={styles.statusSelect}
                      value={selectedProfile.status}
                      disabled={updatingStatus}
                      onChange={(e) =>
                        handleStatusChange(e.target.value as ProfileStatus)
                      }
                      data-testid="admin-modal-status-dropdown"
                    >
                      <option value="UNVERIFIED">Unverified</option>
                      <option value="VERIFIED">Verified</option>
                      <option value="IGNORED">Ignored</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    className={styles.modalCloseBtn}
                    onClick={() => setSelectedProfile(null)}
                  >
                    <X size={14} aria-hidden="true" />
                    Close View
                  </button>

                  {modalFeedback && (
                    <div className={styles.statusFeedbackInline} role="status">
                      {modalFeedback}
                    </div>
                  )}
                  {modalError && (
                    <div className={styles.statusErrorInline} role="alert">
                      {modalError}
                    </div>
                  )}
                </>
              }
            />
          </div>
        </div>
      )}

      {/* Legacy `profiles` Edit Modal (reuses existing ProfileForm without creating a new editor) */}
      {editingLegacyProfile && (
        <div
          className={styles.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-label={`Edit profile ${editingLegacyProfile.name}`}
          onClick={() => setEditingLegacyProfile(null)}
        >
          <div
            className={styles.editModalContent}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                marginBottom: "0.75rem",
              }}
            >
              <button
                type="button"
                className={styles.modalCloseBtn}
                onClick={() => setEditingLegacyProfile(null)}
              >
                <X size={14} aria-hidden="true" />
                Close
              </button>
            </div>
            <ProfileForm
              currentUser={currentUser}
              initialProfile={editingLegacyProfile}
              apiBasePath={resolvedApiBase}
              onSuccess={() => {
                setEditingLegacyProfile(null);
                fetchUnifiedProfiles();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

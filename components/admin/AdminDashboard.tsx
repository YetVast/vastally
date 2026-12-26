"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Filter,
  FlaskConical,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  X,
} from "lucide-react";
import { AddProfileModal } from "@/components/add-profile/AddProfileModal";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import { ProfileViewModal } from "@/components/seeker/ProfileViewModal";
import { LoadingOverlay, useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { useNotification } from "@/components/ui/NotificationToast";
import { TabSearchBar } from "@/components/ui/TabSearchBar";
import { formatProfileStatusLabel, normalizeModerationStatus } from "@/lib/seeker/status";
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
  initialProfiles?: UnifiedAdminProfileDto[];
  testDataEnabled?: boolean;
  unitSlug?: string;
  unitDisplayName?: string;
  apiBasePath?: string;
  unitBasePath?: string;
  settingsHref?: string;
  addProfileHref?: string;
  testHrefBase?: string;
}

export function AdminDashboard({
  currentUser,
  initialStats,
  initialProfiles,
  testDataEnabled = false,
  unitSlug,
  unitDisplayName,
  apiBasePath,
  unitBasePath,
  settingsHref,
  addProfileHref,
  testHrefBase,
}: AdminDashboardProps) {
  const { notify } = useNotification();
  const { startLoading, stopLoading, runWithLoading, showError } = useLoadingOverlay();
  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const resolvedApiBase =
    apiBasePath ?? (unitSlug ? `/api/units/${encodeURIComponent(unitSlug)}` : "/api");
  const resolvedUnitBase = unitBasePath ?? (unitSlug ? `/${unitSlug}` : "");
  const resolvedDisplayName = unitDisplayName || "VMV Unit";
  const resolvedSettingsHref =
    settingsHref ?? `/editunit/${encodeURIComponent(unitSlug || "vastalliance")}`;
  const resolvedAddProfileHref =
    addProfileHref ?? (unitSlug ? `/${unitSlug}/addprofile` : "/addprofile");
  const resolvedTestHrefBase = testHrefBase ?? "/unitadmin/test";
  const shareUnit = {
    unitSlug: (unitSlug || "vastalliance").trim().toLowerCase(),
    unitDisplayName: resolvedDisplayName,
  };

  const [counts, setCounts] = useState<UnifiedAdminProfileCounts>({
    totalProfiles: initialStats?.totalProfiles ?? 0,
    pendingProfiles: initialStats?.pendingProfiles ?? 0,
    verifiedProfiles: initialStats?.verifiedProfiles ?? 0,
    ignoredProfiles: initialStats?.ignoredProfiles ?? 0,
  });

  // Default filter selection: Total Profiles ("")
  const [statusFilter, setStatusFilter] = useState<ProfileStatus | "">("");
  const [profileTypeFilter, setProfileTypeFilter] = useState<"" | "Bride" | "Groom">("");
  const [createdByFilter, setCreatedByFilter] = useState<"" | "UnitAdmin" | "Seeker">("");
  const [draftStatusFilter, setDraftStatusFilter] = useState<ProfileStatus | "">("");
  const [draftProfileTypeFilter, setDraftProfileTypeFilter] = useState<"" | "Bride" | "Groom">("");
  const [draftCreatedByFilter, setDraftCreatedByFilter] = useState<"" | "UnitAdmin" | "Seeker">("");
  const [filterOpen, setFilterOpen] = useState(false);
  const filterAnchorRef = useRef<HTMLDivElement>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(initialProfiles?.length ?? 0);
  const [profiles, setProfiles] = useState<UnifiedAdminProfileDto[]>(initialProfiles ?? []);
  const [loading, setLoading] = useState(initialProfiles === undefined);
  const [loadingMessage, setLoadingMessage] = useState("Loading profiles...");
  const [error, setError] = useState("");

  // Single unified Profile View modal (reused identically with Seeker!)
  const [selectedProfile, setSelectedProfile] = useState<UnifiedAdminProfileDto | null>(
    null
  );
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [modalFeedback, setModalFeedback] = useState("");
  const [modalError, setModalError] = useState("");
  const [editingLegacyProfile, setEditingLegacyProfile] = useState<ProfileRecord | null>(
    null
  );
  const [addProfileModalOpen, setAddProfileModalOpen] = useState(false);

  useEffect(() => {
    if (!filterOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        filterAnchorRef.current &&
        event.target instanceof Node &&
        !filterAnchorRef.current.contains(event.target)
      ) {
        setFilterOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFilterOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [filterOpen]);

  const fetchUnifiedProfiles = useCallback(
    async (opts?: {
      message?: string;
      showOverlay?: boolean;
      status?: ProfileStatus | "";
      profileType?: "" | "Bride" | "Groom";
      createdBy?: "" | "UnitAdmin" | "Seeker";
      search?: string;
      page?: number;
    }) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const reqSeq = ++requestSeqRef.current;

      const msg = opts?.message || "Loading profiles...";
      setLoadingMessage(msg);
      setLoading(true);
      setError("");
      const overlayToken = opts?.showOverlay ? startLoading(msg) : null;

      try {
        const effStatus = opts?.status !== undefined ? opts.status : statusFilter;
        const effType = opts?.profileType !== undefined ? opts.profileType : profileTypeFilter;
        const effCreator = opts?.createdBy !== undefined ? opts.createdBy : createdByFilter;
        const effSearch = opts?.search !== undefined ? opts.search : searchQuery;
        const effPage = opts?.page !== undefined ? opts.page : page;

        const params = new URLSearchParams();
        if (effStatus) params.set("status", effStatus);
        if (effType) params.set("profileType", effType);
        if (effCreator) params.set("createdBy", effCreator);
        if (effSearch.trim()) params.set("search", effSearch.trim());
        params.set("page", String(effPage));
        params.set("limit", "10");

        const res = await fetch(
          `${resolvedApiBase}/admin/unified-profiles?${params.toString()}`,
          { cache: "no-store", signal: controller.signal }
        );
        const data = await res.json().catch(() => ({}));
        if (reqSeq !== requestSeqRef.current) return;
        if (!res.ok) {
          throw new Error(data?.error || "Failed to load profiles.");
        }

        setProfiles(
          (data.profiles || []).map((p: UnifiedAdminProfileDto) => ({
            ...p,
            status: normalizeModerationStatus(p.status),
            cardDto: {
              ...p.cardDto,
              status: normalizeModerationStatus(p.cardDto.status),
            },
          }))
        );
        if (data.counts) {
          setCounts(data.counts);
        }
        setTotalCount(data.total ?? 0);
        setTotalPages(data.totalPages ?? 1);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        if (reqSeq !== requestSeqRef.current) return;
        const msgErr = (err as Error).message || "Failed to load profiles.";
        setError(msgErr);
        showError(msgErr, "Unable to Load Profiles");
      } finally {
        if (overlayToken !== null) {
          stopLoading(overlayToken);
        }
        if (reqSeq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [
      resolvedApiBase,
      statusFilter,
      profileTypeFilter,
      createdByFilter,
      searchQuery,
      page,
      startLoading,
      stopLoading,
      showError,
    ]
  );

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const isFirstFetchRef = useRef(true);
  useEffect(() => {
    if (!isFirstFetchRef.current) return;
    isFirstFetchRef.current = false;
    void fetchUnifiedProfiles({
      message: "Loading profiles...",
      showOverlay: false,
    });
  }, [fetchUnifiedProfiles]);

  const handleSelectCountCard = (nextStatus: ProfileStatus | "") => {
    const label = nextStatus ? formatProfileStatusLabel(nextStatus) : "All Profiles";
    const msg = `Loading ${label}...`;
    // Activate loading synchronously inside click handler before network request begins
    setLoadingMessage(msg);
    setLoading(true);
    setStatusFilter(nextStatus);
    setDraftStatusFilter(nextStatus);
    setPage(1);
    void fetchUnifiedProfiles({
      status: nextStatus,
      page: 1,
      message: msg,
      showOverlay: true,
    });
  };

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingMessage("Applying filters...");
    setLoading(true);
    setStatusFilter(draftStatusFilter);
    setProfileTypeFilter(draftProfileTypeFilter);
    setCreatedByFilter(draftCreatedByFilter);
    setPage(1);
    setFilterOpen(false);
    void fetchUnifiedProfiles({
      status: draftStatusFilter,
      profileType: draftProfileTypeFilter,
      createdBy: draftCreatedByFilter,
      page: 1,
      message: "Applying filters...",
      showOverlay: true,
    });
  };

  const handleResetFilters = () => {
    setLoadingMessage("Loading all profiles...");
    setLoading(true);
    setDraftStatusFilter("");
    setDraftProfileTypeFilter("");
    setDraftCreatedByFilter("");
    setStatusFilter("");
    setProfileTypeFilter("");
    setCreatedByFilter("");
    setPage(1);
    setFilterOpen(false);
    void fetchUnifiedProfiles({
      status: "",
      profileType: "",
      createdBy: "",
      page: 1,
      message: "Loading all profiles...",
      showOverlay: true,
    });
  };

  const handleOpenRow = (profile: UnifiedAdminProfileDto) => {
    setModalFeedback("");
    setModalError("");
    setSelectedProfile(profile);
  };

  const handleStatusChange = async (
    targetProfile: UnifiedAdminProfileDto,
    nextStatus: ProfileStatus
  ) => {
    if (updatingStatus || nextStatus === targetProfile.status) {
      return;
    }
    setUpdatingStatus(true);
    setModalFeedback("");
    setModalError("");
    try {
      await runWithLoading(
        `Updating status to ${formatProfileStatusLabel(nextStatus)}...`,
        async () => {
          const res = await fetch(
            `${resolvedApiBase}/admin/unified-profiles/${encodeURIComponent(targetProfile.profileId)}/status`,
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

          const updated: UnifiedAdminProfileDto = {
            ...data.profile,
            status: normalizeModerationStatus(data.profile.status),
            cardDto: {
              ...data.profile.cardDto,
              status: normalizeModerationStatus(data.profile.cardDto.status),
            },
          };
          if (selectedProfile?.profileId === targetProfile.profileId) {
            setSelectedProfile(updated);
          }
          if (data.counts) {
            setCounts(data.counts);
          }
          const msg = `Status updated to ${formatProfileStatusLabel(updated.status)}.`;
          setModalFeedback(msg);
          notify({ type: "success", message: msg });
          await fetchUnifiedProfiles({ message: "Refreshing profiles...", showOverlay: false });
        },
        {
          errorTitle: "Status Update Failed",
          key: `status-${targetProfile.profileId}`,
        }
      );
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
      key: "NOT_VERIFIED",
      label: "Not Verified",
      value: counts.pendingProfiles,
      valueClass: styles.statValueNotVerified,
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
    return styles.badgeNotVerified;
  };

  const hasActiveFilters = Boolean(statusFilter || profileTypeFilter || createdByFilter);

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
          <Link
            href={resolvedAddProfileHref}
            className={styles.addProfileButton}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              setAddProfileModalOpen(true);
            }}
          >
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

      {/* Filter Controls, Utility & Search Row (Search expands to occupy the full row) */}
      <div
        className={`${styles.toolbar} ${
          searchExpanded ? styles.toolbarSearchExpanded : ""
        }`}
        data-testid="admin-filter-search-row"
        data-search-expanded={searchExpanded ? "true" : "false"}
      >
        {!searchExpanded && (
          <div className={styles.filterAnchor} ref={filterAnchorRef}>
            <button
              type="button"
              className={`${styles.filterBtn} ${hasActiveFilters ? styles.filterBtnActive : ""}`}
              aria-expanded={filterOpen}
              aria-controls="admin-filter-popover"
              data-testid="admin-filter-btn"
              onClick={() => {
                setDraftStatusFilter(statusFilter);
                setDraftProfileTypeFilter(profileTypeFilter);
                setDraftCreatedByFilter(createdByFilter);
                setFilterOpen((prev) => !prev);
              }}
            >
              <Filter size={15} aria-hidden="true" />
              <span>Filter</span>
            </button>

            <span className={styles.resultCountPill} data-testid="admin-result-count">
              {totalCount} result{totalCount === 1 ? "" : "s"}
            </span>

            {filterOpen && (
              <form
                id="admin-filter-popover"
                className={styles.filterPopover}
                onSubmit={handleApplyFilters}
                aria-label="Filter profiles"
                data-testid="admin-filter-popover"
              >
                <div className={styles.filterPopoverHeader}>
                  <span className={styles.filterPopoverTitle}>Filter Profiles</span>
                  <button
                    type="button"
                    className={styles.filterCloseBtn}
                    aria-label="Close filter dropdown"
                    onClick={() => setFilterOpen(false)}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>

                <div className={styles.filterField}>
                  <label className={styles.filterLabel} htmlFor="admin-filter-status">
                    Status
                  </label>
                  <select
                    id="admin-filter-status"
                    className={styles.filterSelect}
                    value={draftStatusFilter}
                    onChange={(e) =>
                      setDraftStatusFilter(e.target.value as ProfileStatus | "")
                    }
                  >
                    <option value="">All Statuses</option>
                    <option value="NOT_VERIFIED">Not Verified</option>
                    <option value="VERIFIED">Verified</option>
                    <option value="IGNORED">Ignored</option>
                  </select>
                </div>

                <div className={styles.filterField}>
                  <label className={styles.filterLabel} htmlFor="admin-filter-type">
                    Profile Type
                  </label>
                  <select
                    id="admin-filter-type"
                    className={styles.filterSelect}
                    value={draftProfileTypeFilter}
                    onChange={(e) =>
                      setDraftProfileTypeFilter(e.target.value as "" | "Bride" | "Groom")
                    }
                  >
                    <option value="">All Types</option>
                    <option value="Bride">Bride</option>
                    <option value="Groom">Groom</option>
                  </select>
                </div>

                <div className={styles.filterField}>
                  <label className={styles.filterLabel} htmlFor="admin-filter-creator">
                    Created By
                  </label>
                  <select
                    id="admin-filter-creator"
                    className={styles.filterSelect}
                    value={draftCreatedByFilter}
                    onChange={(e) =>
                      setDraftCreatedByFilter(e.target.value as "" | "UnitAdmin" | "Seeker")
                    }
                  >
                    <option value="">All Sources</option>
                    <option value="UnitAdmin">UnitAdmin</option>
                    <option value="Seeker">Seeker</option>
                  </select>
                </div>

                <div className={styles.filterActions}>
                  <button
                    type="button"
                    className={styles.filterResetBtn}
                    onClick={handleResetFilters}
                    data-testid="admin-filter-show-all-btn"
                  >
                    Show All
                  </button>
                  <button type="submit" className={styles.filterApplyBtn}>
                    Apply Filter
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        <div
          className={`${styles.searchCenterSlot} ${
            searchExpanded ? styles.searchCenterSlotExpanded : ""
          }`}
        >
          <TabSearchBar
            inline={!searchExpanded}
            activeQuery={searchQuery}
            expanded={searchExpanded}
            onExpandedChange={(next) => {
              setSearchExpanded(next);
              if (next) setFilterOpen(false);
            }}
            disabled={loading}
            placeholder="Search by profile name, type, owner, occupation, or DOB..."
            ariaLabel="Search unit profiles"
            onSubmitSearch={(q) => {
              setLoadingMessage(`Searching profiles for "${q}"...`);
              setLoading(true);
              setSearchQuery(q);
              setPage(1);
              void fetchUnifiedProfiles({
                search: q,
                page: 1,
                message: `Searching profiles for "${q}"...`,
                showOverlay: true,
              });
            }}
            onClearSearch={() => {
              setLoadingMessage("Loading profiles...");
              setLoading(true);
              setSearchQuery("");
              setPage(1);
              void fetchUnifiedProfiles({
                search: "",
                page: 1,
                message: "Loading profiles...",
                showOverlay: true,
              });
            }}
            testIdPrefix="admin-tab-search"
          />
        </div>

        {!searchExpanded && (
          <div className={styles.toolbarRight}>
            <button
              type="button"
              className={styles.iconBtn}
              title="Refresh profiles"
              aria-label="Refresh profiles"
              disabled={loading}
              onClick={() => fetchUnifiedProfiles({ message: "Refreshing profiles...", showOverlay: true })}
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
        )}
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <LoadingOverlay visible={true} message={loadingMessage} mode="inline" />
      ) : (
        <>
          {/* Desktop Table View (hidden on mobile) */}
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
                {profiles.length === 0 ? (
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
                      <td className={styles.nameCell}>
                        <div className={styles.nameWithThumb}>
                          <DefaultProfileImage
                            profileType={p.profileType}
                            src={p.cardDto.photos[0]?.previewUrl ?? null}
                            subjectName={p.profileName}
                            className={styles.rowAvatar}
                            imgClassName={styles.rowAvatarImg}
                            loading="lazy"
                            testId="unitadmin-row-avatar"
                          />
                          <span>{p.profileName}</span>
                        </div>
                      </td>
                      <td>
                        <span className={styles.typePill}>{p.profileType}</span>
                      </td>
                      <td className={styles.dobCell}>{p.dateOfBirthDisplay}</td>
                      <td className={styles.ownerCell}>{p.ownerDisplay}</td>
                      <td>{p.createdByLabel}</td>
                      <td>
                        <span className={`${styles.badge} ${getStatusBadgeClass(p.status)}`}>
                          {formatProfileStatusLabel(p.status)}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Vertically Stacked Card List (no horizontal scrolling) */}
          <div className={styles.mobileCardList} data-testid="unitadmin-mobile-cards">
            {profiles.length === 0 ? (
              <div className={styles.emptyCard}>
                No profiles found matching your criteria.
              </div>
            ) : (
              profiles.map((p) => (
                <article
                  key={p.profileId}
                  className={styles.mobileProfileCard}
                  onClick={() => handleOpenRow(p)}
                >
                  <div
                    className={styles.mobileCardTitleRow}
                    role="button"
                    tabIndex={0}
                    aria-label={`Open profile details for ${p.profileName}`}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleOpenRow(p);
                      }
                    }}
                  >
                    <DefaultProfileImage
                      profileType={p.profileType}
                      src={p.cardDto.photos[0]?.previewUrl ?? null}
                      subjectName={p.profileName}
                      className={styles.mobileAvatar}
                      imgClassName={styles.rowAvatarImg}
                      loading="lazy"
                      testId="unitadmin-mobile-avatar"
                    />
                    <span className={styles.mobileProfileName}>{p.profileName}</span>
                    <span className={styles.dobPill}>{p.cardDto.birthYearMonthDisplay || p.dateOfBirthDisplay}</span>
                    <span className={styles.typePill}>{p.profileType}</span>
                    <span className={`${styles.badge} ${getStatusBadgeClass(p.status)}`}>
                      {formatProfileStatusLabel(p.status)}
                    </span>
                  </div>
                  <div className={styles.mobileCardMetaRow}>
                    <span className={styles.mobileMetaText}>
                      {p.ownerDisplay} · {p.createdByLabel}
                    </span>
                    <select
                      aria-label={`Change status for ${p.profileName}`}
                      className={styles.mobileStatusSelect}
                      value={p.status}
                      disabled={updatingStatus}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        e.stopPropagation();
                        handleStatusChange(p, e.target.value as ProfileStatus);
                      }}
                    >
                      <option value="NOT_VERIFIED">Not Verified</option>
                      <option value="VERIFIED">Verified</option>
                      <option value="IGNORED">Ignored</option>
                    </select>
                  </div>
                </article>
              ))
            )}
          </div>
        </>
      )}

      {/* Pagination */}
      <div className={styles.pagination}>
        <span className={styles.pageInfo}>
          Showing {profiles.length} of {totalCount} profiles (Page {page} of {totalPages})
        </span>
        <div className={styles.pageControls}>
          <button
            type="button"
            className={styles.pageBtn}
            disabled={page <= 1 || loading}
            onClick={() => {
              const nextPage = Math.max(1, page - 1);
              setLoadingMessage(`Loading page ${nextPage}...`);
              setLoading(true);
              setPage(nextPage);
              void fetchUnifiedProfiles({
                page: nextPage,
                message: `Loading page ${nextPage}...`,
                showOverlay: true,
              });
            }}
          >
            Previous
          </button>
          <button
            type="button"
            className={styles.pageBtn}
            disabled={page >= totalPages || loading}
            onClick={() => {
              const nextPage = Math.min(totalPages, page + 1);
              setLoadingMessage(`Loading page ${nextPage}...`);
              setLoading(true);
              setPage(nextPage);
              void fetchUnifiedProfiles({
                page: nextPage,
                message: `Loading page ${nextPage}...`,
                showOverlay: true,
              });
            }}
          >
            Next
          </button>
        </div>
      </div>

      {/* SINGLE Shared Profile View Modal (identical to Seeker!) */}
      <ProfileViewModal
        profile={selectedProfile?.cardDto ?? null}
        viewerRole="UNIT_ADMIN"
        showContactOption={false}
        showNotesSection={false}
        showStatusBadge={true}
        showLinkageBadge={false}
        shareUnit={shareUnit}
        testId="unitadmin-profile-modal"
        onClose={() => setSelectedProfile(null)}
        actions={
          selectedProfile ? (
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
                    handleStatusChange(selectedProfile, e.target.value as ProfileStatus)
                  }
                  data-testid="admin-modal-status-dropdown"
                >
                  <option value="NOT_VERIFIED">Not Verified</option>
                  <option value="VERIFIED">Verified</option>
                  <option value="IGNORED">Ignored</option>
                </select>
              </div>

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
          ) : undefined
        }
      />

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
                className={styles.editCloseBtn}
                onClick={() => setEditingLegacyProfile(null)}
                aria-label="Close edit profile modal"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <ProfileForm
              currentUser={currentUser}
              initialProfile={editingLegacyProfile}
              apiBasePath={resolvedApiBase}
              onSuccess={() => {
                setEditingLegacyProfile(null);
                fetchUnifiedProfiles({ message: "Refreshing profiles...", showOverlay: true });
              }}
            />
          </div>
        </div>
      )}

      <AddProfileModal
        open={addProfileModalOpen}
        onClose={() => setAddProfileModalOpen(false)}
        apiBasePath={resolvedApiBase}
        unitBasePath={resolvedUnitBase}
        addProfileHref={resolvedAddProfileHref}
      />
    </div>
  );
}

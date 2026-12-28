"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Filter, FlaskConical, Pencil, RefreshCw, X } from "lucide-react";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import { ProfileViewModal } from "@/components/seeker/ProfileViewModal";
import { LoadingOverlay, useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { useNotification } from "@/components/ui/NotificationToast";
import { TabSearchBar } from "@/components/ui/TabSearchBar";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import { formatProfileStatusLabel } from "@/lib/seeker/status";
import { useCloseOnOutsideClick } from "@/lib/ui/useDismiss";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type {
  UnifiedAdminProfileCounts,
  UnifiedAdminProfileDto,
  UnifiedAdminProfilesListResult,
} from "@/services/admin-profiles.service";
import type { ProfileRecord, ProfileStatus } from "@/types/profile";
import styles from "./AdminDashboard.module.css";

const PAGE_SIZE = 10;
const NO_FILTERS = { status: "", profileType: "", createdBy: "" };
type Filters = typeof NO_FILTERS;
type Query = Filters & { search: string; page: number };

const STATUS_OPTIONS: ProfileStatus[] = ["NOT_VERIFIED", "VERIFIED", "IGNORED"];
const STATUS_BADGES: Record<string, string> = {
  VERIFIED: styles.badgeVerified,
  IGNORED: styles.badgeIgnored,
};
const FILTER_FIELDS: Array<{
  name: keyof Filters;
  label: string;
  all: string;
  options: string[];
}> = [
  { name: "status", label: "Status", all: "All Statuses", options: STATUS_OPTIONS },
  { name: "profileType", label: "Profile Type", all: "All Types", options: ["Bride", "Groom"] },
  { name: "createdBy", label: "Created By", all: "All Sources", options: ["UnitAdmin", "Seeker"] },
];

const isStatus = (value: string): value is ProfileStatus =>
  STATUS_OPTIONS.some((status) => status === value);

function StatusBadge({ status }: { status: ProfileStatus }) {
  return (
    <span className={`${styles.badge} ${STATUS_BADGES[status] ?? styles.badgeNotVerified}`}>
      {formatProfileStatusLabel(status)}
    </span>
  );
}

function StatusOptions() {
  return STATUS_OPTIONS.map((status) => (
    <option key={status} value={status}>
      {formatProfileStatusLabel(status)}
    </option>
  ));
}

/** Makes a row or card open on Enter and Space as well as on a click. */
function openOnKey(open: () => void) {
  return (event: React.KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    open();
  };
}

export interface UnitProfilesPanelProps {
  /** The first page of profiles, when the server already looked it up. */
  initialStats?: UnifiedAdminProfileCounts;
  initialProfiles?: UnifiedAdminProfileDto[];
  testDataEnabled?: boolean;
  unitId: string;
  unitSlug: string;
  unitDisplayName: string;
}

/** The bureau's candidates: counts, filters, search, and one window to view and verify each. */
export function UnitProfilesPanel({
  initialStats,
  initialProfiles,
  testDataEnabled = false,
  unitId,
  unitSlug,
  unitDisplayName,
}: UnitProfilesPanelProps) {
  const paths = unitPaths(unitSlug);
  const shareUnit = { unitSlug, unitDisplayName };
  const { notify } = useNotification();
  const { startLoading, stopLoading, runWithLoading, showError } = useLoadingOverlay();
  const requestRef = useRef<AbortController | null>(null);

  const [counts, setCounts] = useState<UnifiedAdminProfileCounts>(
    initialStats ?? { totalProfiles: 0, pendingProfiles: 0, verifiedProfiles: 0, ignoredProfiles: 0 }
  );
  const [query, setQuery] = useState<Query>({ ...NO_FILTERS, search: "", page: 1 });
  const [profiles, setProfiles] = useState(initialProfiles ?? []);
  const [total, setTotal] = useState(initialStats?.totalProfiles ?? initialProfiles?.length ?? 0);
  const [loadingMessage, setLoadingMessage] = useState(
    initialProfiles ? "" : "Loading profiles..."
  );
  const [error, setError] = useState("");
  const loading = Boolean(loadingMessage);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const [draftFilters, setDraftFilters] = useState<Filters>(NO_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterAnchorRef = useCloseOnOutsideClick(filterOpen, () => setFilterOpen(false));
  const [searchExpanded, setSearchExpanded] = useState(false);

  const [selected, setSelected] = useState<UnifiedAdminProfileDto | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; failed: boolean } | null>(null);
  const [editingLegacyProfile, setEditingLegacyProfile] = useState<ProfileRecord | null>(null);

  const load = useCallback(
    async (next: Query, message: string, { overlay = true } = {}) => {
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      setQuery(next);
      setLoadingMessage(message);
      setError("");
      const token = overlay ? startLoading(message) : null;
      try {
        const params = new URLSearchParams({ page: String(next.page), limit: String(PAGE_SIZE) });
        for (const name of ["status", "profileType", "createdBy", "search"] as const) {
          if (next[name]) params.set(name, next[name]);
        }
        const data = await apiJson<UnifiedAdminProfilesListResult>(
          `${unitPaths(unitSlug).api}/admin/unified-profiles?${params}`,
          { signal: controller.signal, errorMessage: "Failed to load profiles." }
        );
        if (controller.signal.aborted) return;
        setProfiles(data.profiles);
        setCounts(data.counts);
        setTotal(data.total);
      } catch (err) {
        if (controller.signal.aborted) return;
        const reason = errorMessage(err, "Failed to load profiles.");
        setError(reason);
        showError(reason, "Unable to Load Profiles");
      } finally {
        if (token !== null) stopLoading(token);
        if (!controller.signal.aborted) setLoadingMessage("");
      }
    },
    [unitSlug, startLoading, stopLoading, showError]
  );

  // The server normally sends the first page along; this covers the case that it did not.
  const needsFirstLoad = useRef(!initialProfiles);
  useEffect(() => {
    if (needsFirstLoad.current) {
      void load({ ...NO_FILTERS, search: "", page: 1 }, "Loading profiles...", { overlay: false });
    }
    return () => requestRef.current?.abort();
  }, [load]);

  const applyFilters = (filters: Filters, message: string) => {
    setDraftFilters(filters);
    setFilterOpen(false);
    void load({ ...query, ...filters, page: 1 }, message);
  };
  const goToPage = (page: number) => load({ ...query, page }, `Loading page ${page}...`);
  const refresh = () => load(query, "Refreshing profiles...");

  const openProfile = (profile: UnifiedAdminProfileDto) => {
    setFeedback(null);
    setSelected(profile);
  };

  const changeStatus = async (profile: UnifiedAdminProfileDto, status: string) => {
    if (updatingStatus || status === profile.status || !isStatus(status)) return;
    setUpdatingStatus(true);
    setFeedback(null);
    try {
      await runWithLoading(
        `Updating status to ${formatProfileStatusLabel(status)}...`,
        async () => {
          const data = await apiJson<{ profile: UnifiedAdminProfileDto }>(
            `${paths.api}/admin/unified-profiles/${encodeURIComponent(profile.profileId)}/status`,
            { method: "PATCH", body: { status }, errorMessage: "Status update failed." }
          );
          setSelected((current) =>
            current?.profileId === profile.profileId ? data.profile : current
          );
          const message = `Status updated to ${formatProfileStatusLabel(data.profile.status)}.`;
          setFeedback({ message, failed: false });
          notify({ type: "success", message });
          await load(query, "Refreshing profiles...", { overlay: false });
        },
        { errorTitle: "Status Update Failed", key: `status-${profile.profileId}` }
      );
    } catch (err) {
      setFeedback({ message: errorMessage(err, "Status update failed."), failed: true });
    } finally {
      setUpdatingStatus(false);
    }
  };

  const afterLegacyEdit = () => {
    setEditingLegacyProfile(null);
    void refresh();
  };

  const countCards = [
    { status: "", label: "Total Profiles", value: counts.totalProfiles, color: "" },
    {
      status: "NOT_VERIFIED",
      label: "Not Verified",
      value: counts.pendingProfiles,
      color: styles.statValueNotVerified,
    },
    {
      status: "VERIFIED",
      label: "Verified",
      value: counts.verifiedProfiles,
      color: styles.statValueVerified,
    },
    {
      status: "IGNORED",
      label: "Ignored",
      value: counts.ignoredProfiles,
      color: styles.statValueIgnored,
    },
  ];

  return (
    <>
      <div className={styles.statsGrid} role="group" aria-label="Filter profiles by status">
        {countCards.map((card) => (
          <button
            key={card.label}
            type="button"
            aria-pressed={query.status === card.status}
            data-testid={`admin-count-card-${card.status || "ALL"}`}
            className={`${styles.statCardButton} ${
              query.status === card.status ? styles.statCardActive : ""
            }`}
            onClick={() =>
              applyFilters(
                { ...query, status: card.status },
                `Loading ${card.status ? card.label : "All Profiles"}...`
              )
            }
          >
            <span className={`${styles.statValue} ${card.color}`}>{card.value}</span>
            <span className={styles.statLabel}>{card.label}</span>
          </button>
        ))}
      </div>

      <div
        className={`${styles.toolbar} ${searchExpanded ? styles.toolbarSearchExpanded : ""}`}
        data-testid="admin-filter-search-row"
        data-search-expanded={searchExpanded}
      >
        {!searchExpanded && (
          <div className={styles.filterAnchor} ref={filterAnchorRef}>
            <button
              type="button"
              className={`${styles.filterBtn} ${
                query.status || query.profileType || query.createdBy ? styles.filterBtnActive : ""
              }`}
              aria-expanded={filterOpen}
              aria-controls="admin-filter-popover"
              data-testid="admin-filter-btn"
              onClick={() => {
                setDraftFilters(query);
                setFilterOpen((open) => !open);
              }}
            >
              <Filter size={15} aria-hidden="true" />
              <span>Filter</span>
            </button>
            <span className={styles.resultCountPill} data-testid="admin-result-count">
              {total} result{total === 1 ? "" : "s"}
            </span>

            {filterOpen && (
              <form
                id="admin-filter-popover"
                className={styles.filterPopover}
                aria-label="Filter profiles"
                data-testid="admin-filter-popover"
                onSubmit={(event) => {
                  event.preventDefault();
                  applyFilters(draftFilters, "Applying filters...");
                }}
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
                {FILTER_FIELDS.map((field) => (
                  <div className={styles.filterField} key={field.name}>
                    <label className={styles.filterLabel} htmlFor={`admin-filter-${field.name}`}>
                      {field.label}
                    </label>
                    <select
                      id={`admin-filter-${field.name}`}
                      className={styles.filterSelect}
                      value={draftFilters[field.name]}
                      onChange={(event) =>
                        setDraftFilters({ ...draftFilters, [field.name]: event.target.value })
                      }
                    >
                      <option value="">{field.all}</option>
                      {field.options.map((option) => (
                        <option key={option} value={option}>
                          {isStatus(option) ? formatProfileStatusLabel(option) : option}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
                <div className={styles.filterActions}>
                  <button
                    type="button"
                    className={styles.filterResetBtn}
                    data-testid="admin-filter-show-all-btn"
                    onClick={() => applyFilters(NO_FILTERS, "Loading all profiles...")}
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
            activeQuery={query.search}
            expanded={searchExpanded}
            onExpandedChange={(expanded) => {
              setSearchExpanded(expanded);
              if (expanded) setFilterOpen(false);
            }}
            disabled={loading}
            placeholder="Search by profile name, type, owner, occupation, or DOB..."
            ariaLabel="Search unit profiles"
            onSubmitSearch={(search) =>
              load({ ...query, search, page: 1 }, `Searching profiles for "${search}"...`)
            }
            onClearSearch={() => load({ ...query, search: "", page: 1 }, "Loading profiles...")}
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
              onClick={refresh}
            >
              <RefreshCw size={15} aria-hidden="true" />
            </button>
            {testDataEnabled && (
              <Link
                href={`/unitadmin/test?unit=${encodeURIComponent(unitId)}&module=profiles`}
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
        <LoadingOverlay visible message={loadingMessage} mode="inline" />
      ) : (
        <>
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
                {profiles.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: "center", padding: "2.25rem" }}>
                      No profiles found matching your criteria.
                    </td>
                  </tr>
                )}
                {profiles.map((profile) => (
                  <tr
                    key={profile.profileId}
                    className={styles.clickableRow}
                    tabIndex={0}
                    role="button"
                    aria-label={`View profile for ${profile.profileName}`}
                    onClick={() => openProfile(profile)}
                    onKeyDown={openOnKey(() => openProfile(profile))}
                  >
                    <td className={styles.nameCell}>
                      <div className={styles.nameWithThumb}>
                        <DefaultProfileImage
                          profileType={profile.profileType}
                          src={profile.cardDto.photos[0]?.previewUrl ?? null}
                          subjectName={profile.profileName}
                          className={styles.rowAvatar}
                          imgClassName={styles.rowAvatarImg}
                          loading="lazy"
                          testId="unitadmin-row-avatar"
                        />
                        <span>{profile.profileName}</span>
                      </div>
                    </td>
                    <td>
                      <span className={styles.typePill}>{profile.profileType}</span>
                    </td>
                    <td className={styles.dobCell}>{profile.dateOfBirthDisplay}</td>
                    <td className={styles.ownerCell}>{profile.ownerDisplay}</td>
                    <td>{profile.createdByLabel}</td>
                    <td>
                      <StatusBadge status={profile.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* The same list as cards, shown on phones instead of the table. */}
          <div className={styles.mobileCardList} data-testid="unitadmin-mobile-cards">
            {profiles.length === 0 && (
              <div className={styles.emptyCard}>No profiles found matching your criteria.</div>
            )}
            {profiles.map((profile) => (
              <article
                key={profile.profileId}
                className={styles.mobileProfileCard}
                onClick={() => openProfile(profile)}
              >
                <div
                  className={styles.mobileCardTitleRow}
                  role="button"
                  tabIndex={0}
                  aria-label={`Open profile details for ${profile.profileName}`}
                  onKeyDown={openOnKey(() => openProfile(profile))}
                >
                  <DefaultProfileImage
                    profileType={profile.profileType}
                    src={profile.cardDto.photos[0]?.previewUrl ?? null}
                    subjectName={profile.profileName}
                    className={styles.mobileAvatar}
                    imgClassName={styles.rowAvatarImg}
                    loading="lazy"
                    testId="unitadmin-mobile-avatar"
                  />
                  <span className={styles.mobileProfileName}>{profile.profileName}</span>
                  <span className={styles.dobPill}>
                    {profile.cardDto.birthYearMonthDisplay || profile.dateOfBirthDisplay}
                  </span>
                  <span className={styles.typePill}>{profile.profileType}</span>
                  <StatusBadge status={profile.status} />
                </div>
                <div className={styles.mobileCardMetaRow}>
                  <span className={styles.mobileMetaText}>
                    {profile.ownerDisplay} · {profile.createdByLabel}
                  </span>
                  <select
                    aria-label={`Change status for ${profile.profileName}`}
                    className={styles.mobileStatusSelect}
                    value={profile.status}
                    disabled={updatingStatus}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => changeStatus(profile, event.target.value)}
                  >
                    <StatusOptions />
                  </select>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      <div className={styles.pagination}>
        <span className={styles.pageInfo}>
          Showing {profiles.length} of {total} profiles (Page {query.page} of {totalPages})
        </span>
        <div className={styles.pageControls}>
          <button
            type="button"
            className={styles.pageBtn}
            disabled={query.page <= 1 || loading}
            onClick={() => goToPage(query.page - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className={styles.pageBtn}
            disabled={query.page >= totalPages || loading}
            onClick={() => goToPage(query.page + 1)}
          >
            Next
          </button>
        </div>
      </div>

      <ProfileViewModal
        profile={selected?.cardDto ?? null}
        viewerRole="UNIT_ADMIN"
        showContactOption={false}
        showNotesSection={false}
        showStatusBadge
        showLinkageBadge={false}
        shareUnit={shareUnit}
        testId="unitadmin-profile-modal"
        onClose={() => setSelected(null)}
        actions={
          selected && (
            <>
              {selected.sourceCollection === "seekers" ? (
                <Link href={paths.editBioData(selected.profileId)} className={styles.modalEditBtn}>
                  <Pencil size={14} aria-hidden="true" />
                  Edit Profile
                </Link>
              ) : (
                <button
                  type="button"
                  className={styles.modalEditBtn}
                  onClick={() => {
                    setEditingLegacyProfile(selected.legacyProfile ?? null);
                    setSelected(null);
                  }}
                >
                  <Pencil size={14} aria-hidden="true" />
                  Edit Profile
                </button>
              )}
              <div className={styles.statusDropdownWrap}>
                <label htmlFor="admin-modal-status-select" className={styles.statusDropdownLabel}>
                  Status:
                </label>
                <select
                  id="admin-modal-status-select"
                  className={styles.statusSelect}
                  value={selected.status}
                  disabled={updatingStatus}
                  onChange={(event) => changeStatus(selected, event.target.value)}
                  data-testid="admin-modal-status-dropdown"
                >
                  <StatusOptions />
                </select>
              </div>
              {feedback && (
                <div
                  className={
                    feedback.failed ? styles.statusErrorInline : styles.statusFeedbackInline
                  }
                  role={feedback.failed ? "alert" : "status"}
                >
                  {feedback.message}
                </div>
              )}
            </>
          )
        }
      />

      {/* Records of the older `profiles` collection have their own, simpler form. */}
      {editingLegacyProfile && (
        <div
          className={styles.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-label={`Edit profile ${editingLegacyProfile.name}`}
          onClick={() => setEditingLegacyProfile(null)}
        >
          <div className={styles.editModalContent} onClick={(event) => event.stopPropagation()}>
            <div className={styles.editModalHeader}>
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
              initialProfile={editingLegacyProfile}
              unitSlug={unitSlug}
              onSuccess={afterLegacyEdit}
              onDeleteSuccess={afterLegacyEdit}
            />
          </div>
        </div>
      )}
    </>
  );
}

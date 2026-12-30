"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  EyeOff,
  Filter,
  FlaskConical,
  Pencil,
  RefreshCw,
  SearchX,
  UserRoundPlus,
  UsersRound,
  X,
} from "lucide-react";
import { LegacyProfileEditor } from "@/components/admin/LegacyProfileEditor";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import { ProfileViewModal } from "@/components/seeker/ProfileViewModal";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadingOverlay, useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { ErrorBanner } from "@/components/ui/NoticeCard";
import { useNotification } from "@/components/ui/NotificationToast";
import { TabSearchBar } from "@/components/ui/TabSearchBar";
import toolbar from "@/components/ui/toolbar.module.css";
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
import lists from "./AdminLists.module.css";

const PAGE_SIZE = 10;
const NO_FILTERS = { status: "", profileType: "", createdBy: "" };
type Filters = typeof NO_FILTERS;
type Query = Filters & { search: string; page: number };

const STATUS_OPTIONS: ProfileStatus[] = ["NOT_VERIFIED", "VERIFIED", "IGNORED"];
/** Who entered a profile, in the words of the bureau. */
const CREATORS: Record<string, string> = { UnitAdmin: "Bureau", Seeker: "Member" };
const FILTER_FIELDS: Array<{
  name: keyof Filters;
  label: string;
  all: string;
  options: string[];
}> = [
  { name: "status", label: "Status", all: "All Statuses", options: STATUS_OPTIONS },
  { name: "profileType", label: "Profile Type", all: "All Types", options: ["Bride", "Groom"] },
  { name: "createdBy", label: "Created By", all: "Everybody", options: Object.keys(CREATORS) },
];

const isStatus = (value: string): value is ProfileStatus =>
  STATUS_OPTIONS.some((status) => status === value);

const filterOptionLabel = (option: string) =>
  isStatus(option) ? formatProfileStatusLabel(option) : (CREATORS[option] ?? option);

interface StatusSelectProps {
  profile: UnifiedAdminProfileDto;
  disabled: boolean;
  onChange: (status: string) => void;
  testId?: string;
}

/** Shows the status of a profile, and changes it. */
function StatusSelect({ profile, disabled, onChange, testId }: StatusSelectProps) {
  return (
    <span className={lists.status} data-status={profile.status}>
      <select
        aria-label={`Status of ${profile.profileName}`}
        value={profile.status}
        disabled={disabled}
        data-testid={testId}
        // The row around it opens the profile.
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => onChange(event.target.value)}
      >
        {STATUS_OPTIONS.map((status) => (
          <option key={status} value={status}>
            {formatProfileStatusLabel(status)}
          </option>
        ))}
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </span>
  );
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
  const { beginNavigationLoading, endNavigationLoading, runWithLoading, showError } =
    useLoadingOverlay();
  const requestRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [counts, setCounts] = useState<UnifiedAdminProfileCounts>(
    initialStats ?? {
      totalProfiles: 0,
      pendingProfiles: 0,
      verifiedProfiles: 0,
      ignoredProfiles: 0,
    }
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
    async (next: Query, message: string) => {
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      setQuery(next);
      setLoadingMessage(message);
      setError("");
      beginNavigationLoading(message);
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
        if (!controller.signal.aborted) {
          setLoadingMessage("");
          endNavigationLoading();
        }
      }
    },
    [unitSlug, beginNavigationLoading, endNavigationLoading, showError]
  );

  // The server normally sends the first page along; this covers the case that it did not.
  const needsFirstLoad = useRef(!initialProfiles);
  useEffect(() => {
    if (needsFirstLoad.current) {
      void load({ ...NO_FILTERS, search: "", page: 1 }, "Loading profiles...");
    }
    return () => requestRef.current?.abort();
  }, [load]);

  const applyFilters = (filters: Filters, message: string) => {
    setDraftFilters(filters);
    setFilterOpen(false);
    void load({ ...query, ...filters, page: 1 }, message);
  };
  const showEverything = () => {
    setDraftFilters(NO_FILTERS);
    setFilterOpen(false);
    void load({ ...NO_FILTERS, search: "", page: 1 }, "Loading all profiles...");
  };
  const goToPage = (page: number) => {
    listRef.current?.scrollIntoView({ block: "start" });
    void load({ ...query, page }, `Loading page ${page}...`);
  };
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
          await load(query, "Refreshing profiles...");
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

  const isFiltered = Boolean(query.status || query.profileType || query.createdBy);
  const isNarrowed = isFiltered || Boolean(query.search);
  const countCards = [
    { status: "", label: "Total Profiles", value: counts.totalProfiles, icon: UsersRound },
    {
      status: "NOT_VERIFIED",
      label: "Not Verified",
      value: counts.pendingProfiles,
      icon: Clock,
    },
    { status: "VERIFIED", label: "Verified", value: counts.verifiedProfiles, icon: BadgeCheck },
    { status: "IGNORED", label: "Ignored", value: counts.ignoredProfiles, icon: EyeOff },
  ];

  return (
    <section className={lists.panel} aria-label="Profiles">
      <div className={styles.stats} role="group" aria-label="Filter profiles by status">
        {countCards.map(({ status, label, value, icon: Icon }) => (
          <button
            key={label}
            type="button"
            className={styles.stat}
            aria-pressed={query.status === status}
            data-status={status}
            data-testid={`admin-count-card-${status || "ALL"}`}
            onClick={() =>
              applyFilters({ ...query, status }, `Loading ${status ? label : "All Profiles"}...`)
            }
          >
            <span className={styles.statIcon} aria-hidden="true">
              <Icon size={21} />
            </span>
            <span className={styles.statValue}>{value}</span>
            <span className={styles.statLabel}>{label}</span>
          </button>
        ))}
      </div>

      <div
        className={`${toolbar.listingToolbar} ${
          searchExpanded ? toolbar.listingToolbarSearchExpanded : ""
        }`}
        data-testid="admin-filter-search-row"
        data-search-expanded={searchExpanded}
      >
        {!searchExpanded && (
          <div className={toolbar.filterDropdownAnchor} ref={filterAnchorRef}>
            <button
              type="button"
              className={`${toolbar.filterToggleButton} ${
                isFiltered ? toolbar.filterToggleButtonActive : ""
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

            {filterOpen && (
              <form
                id="admin-filter-popover"
                className={toolbar.filterPopover}
                aria-label="Filter profiles"
                data-testid="admin-filter-popover"
                onSubmit={(event) => {
                  event.preventDefault();
                  applyFilters(draftFilters, "Applying filters...");
                }}
              >
                <div className={toolbar.filterPopoverHeader}>
                  <span className={toolbar.filterPopoverTitle}>Filter Profiles</span>
                  <button
                    type="button"
                    className={toolbar.filterCloseBtn}
                    aria-label="Close filter dropdown"
                    onClick={() => setFilterOpen(false)}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
                {FILTER_FIELDS.map((field) => (
                  <div className={toolbar.filterField} key={field.name}>
                    <label className={toolbar.filterLabel} htmlFor={`admin-filter-${field.name}`}>
                      {field.label}
                    </label>
                    <select
                      id={`admin-filter-${field.name}`}
                      className={toolbar.filterSelect}
                      value={draftFilters[field.name]}
                      onChange={(event) =>
                        setDraftFilters({ ...draftFilters, [field.name]: event.target.value })
                      }
                    >
                      <option value="">{field.all}</option>
                      {field.options.map((option) => (
                        <option key={option} value={option}>
                          {filterOptionLabel(option)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
                <div className={toolbar.filterActionsRow}>
                  <button
                    type="button"
                    className={toolbar.filterBtnSecondary}
                    data-testid="admin-filter-show-all-btn"
                    onClick={() => applyFilters(NO_FILTERS, "Loading all profiles...")}
                  >
                    Show All
                  </button>
                  <button type="submit" className={toolbar.filterBtnPrimary}>
                    Apply Filter
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        <div
          className={`${toolbar.searchCenterSlot} ${
            searchExpanded ? toolbar.searchCenterSlotExpanded : ""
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
          <div className={lists.toolbarEnd}>
            <span className={lists.resultCount} data-testid="admin-result-count">
              {total} result{total === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              className={lists.roundButton}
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
                className={lists.roundButton}
              >
                <FlaskConical size={14} aria-hidden="true" />
                Test Data
              </Link>
            )}
          </div>
        )}
      </div>

      <ErrorBanner message={error} />

      {loading && profiles.length === 0 ? (
        <LoadingOverlay visible message={loadingMessage} mode="inline" />
      ) : (
        <div ref={listRef} data-testid="unitadmin-unified-table">
          {profiles.length > 0 ? (
            <div className={lists.list} aria-busy={loading}>
              <table className={lists.table}>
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
                  {profiles.map((profile) => (
                    <tr
                      key={profile.profileId}
                      className={`${lists.opens} ${styles.profile}`}
                      onClick={() => openProfile(profile)}
                    >
                      <td className={styles.profileName}>
                        <div className={lists.person}>
                          <DefaultProfileImage
                            profileType={profile.profileType}
                            src={profile.cardDto.photos[0]?.previewUrl ?? null}
                            subjectName={profile.profileName}
                            className={lists.avatar}
                            loading="lazy"
                            testId="unitadmin-row-avatar"
                          />
                          <button
                            type="button"
                            className={lists.name}
                            aria-label={`View profile for ${profile.profileName}`}
                          >
                            {profile.profileName}
                          </button>
                        </div>
                      </td>
                      <td className={styles.profileType}>{profile.profileType}</td>
                      <td className={styles.profileBirth}>{profile.dateOfBirthDisplay}</td>
                      <td className={styles.profileOwner}>{profile.ownerDisplay}</td>
                      <td className={styles.profileCreator}>{CREATORS[profile.createdByLabel]}</td>
                      <td className={styles.profileStatus}>
                        <StatusSelect
                          profile={profile}
                          disabled={updatingStatus}
                          onChange={(status) => changeStatus(profile, status)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : isNarrowed ? (
            <EmptyState
              icon={SearchX}
              title="No Profile Fits"
              actions={
                <button type="button" className={lists.button} onClick={showEverything}>
                  Show All Profiles
                </button>
              }
            >
              No profile of this bureau matches the search and the filters.
            </EmptyState>
          ) : (
            <EmptyState icon={UserRoundPlus} title="No Profiles Yet">
              Profiles that you or your members add appear here. Start with Add Profile at the top.
            </EmptyState>
          )}
        </div>
      )}

      {profiles.length > 0 && (
        <div className={styles.pagination}>
          <span>
            {(query.page - 1) * PAGE_SIZE + 1} to {(query.page - 1) * PAGE_SIZE + profiles.length}{" "}
            of {total}
          </span>
          {totalPages > 1 && (
            <div className={styles.pageButtons}>
              <button
                type="button"
                className={lists.button}
                disabled={query.page <= 1 || loading}
                onClick={() => goToPage(query.page - 1)}
              >
                <ChevronLeft size={16} aria-hidden="true" />
                Previous
              </button>
              <button
                type="button"
                className={lists.button}
                disabled={query.page >= totalPages || loading}
                onClick={() => goToPage(query.page + 1)}
              >
                Next
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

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
                <Link
                  href={paths.editBioData(selected.profileId)}
                  className={lists.mainButton}
                  data-main
                >
                  <Pencil size={15} aria-hidden="true" />
                  Edit Profile
                </Link>
              ) : (
                <button
                  type="button"
                  className={lists.mainButton}
                  data-main
                  onClick={() => {
                    setEditingLegacyProfile(selected.legacyProfile ?? null);
                    setSelected(null);
                  }}
                >
                  <Pencil size={15} aria-hidden="true" />
                  Edit Profile
                </button>
              )}
              <div className={lists.statusField}>
                <span aria-hidden="true">Status:</span>
                <StatusSelect
                  profile={selected}
                  disabled={updatingStatus}
                  onChange={(status) => changeStatus(selected, status)}
                  testId="admin-modal-status-dropdown"
                />
              </div>
              {feedback && (
                <p
                  className={`${lists.feedback} ${feedback.failed ? lists.feedbackFailed : ""}`}
                  role={feedback.failed ? "alert" : "status"}
                >
                  {feedback.message}
                </p>
              )}
            </>
          )
        }
      />

      {/* Records of the older `profiles` collection have their own, simpler form. */}
      {editingLegacyProfile && (
        <LegacyProfileEditor
          profile={editingLegacyProfile}
          unitSlug={unitSlug}
          onClose={() => setEditingLegacyProfile(null)}
          onChanged={afterLegacyEdit}
        />
      )}
    </section>
  );
}

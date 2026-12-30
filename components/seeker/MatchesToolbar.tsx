"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpDown, Check, Filter, Plus, X } from "lucide-react";
import { TabSearchBar } from "@/components/ui/TabSearchBar";
import {
  describeBirthFilter,
  getMaxSelectableBirthYearMonth,
  parseBirthYearMonth,
} from "@/lib/seeker/match-filters";
import { useCloseOnOutsideClick } from "@/lib/ui/useDismiss";
import { useResetOnChange } from "@/lib/ui/useResetOnChange";
import type {
  BirthYearMonthFilter,
  CandidateProfileCardDto,
  MatchSectionTab,
  MatchSortOption,
  MatchTabCountsDto,
} from "@/types/alliance";
import toolbar from "@/components/ui/toolbar.module.css";
import styles from "./MatchesClient.module.css";

/** What the member is looking at; every change of it asks the server for a new list. */
export interface MatchesView {
  tab: MatchSectionTab;
  birth: BirthYearMonthFilter;
  /** The birth range comes from the one-click button instead of the filter form. */
  isQuickFilter: boolean;
  search: string;
  entryType: "all" | "private" | "matches";
  linkage: "all" | "linked" | "unlinked";
  sort: MatchSortOption;
  limit: number;
}

export const ALL_BIRTH_DATES: BirthYearMonthFilter = { mode: "all" };
const NO_FILTERS = {
  birth: ALL_BIRTH_DATES,
  isQuickFilter: false,
  entryType: "all",
  linkage: "all",
} as const;

const MATCHES_TABS = [
  { id: "open", label: "Open" },
  { id: "received", label: "Received" },
  { id: "sent", label: "Sent" },
] as const;

const SORT_OPTIONS: Array<{ id: MatchSortOption; label: string; testId: string }> = [
  { id: "default", label: "Default order", testId: "sort-option-default" },
  {
    id: "latest_private_note",
    label: "Latest private note updated first",
    testId: "sort-option-latest-private-note",
  },
];

const TAB_TEXTS: Partial<Record<MatchSectionTab, { filterTitle: string; search: string }>> = {
  saved: {
    filterTitle: "Filter Saved Profiles",
    search: "Search saved or private profiles...",
  },
  hidden: { filterTitle: "Filter Hidden Profiles", search: "Search hidden profiles..." },
  contacted: { filterTitle: "Filter Contacted Profiles", search: "Search contacted profiles..." },
};
const DEFAULT_TEXTS = {
  filterTitle: "Birth Year / Month Filter",
  search: "Search by name, occupation, education, or location...",
};

/** Offers brides older and grooms younger candidates, going by the primary profile's birth. */
function getQuickFilter(primary: CandidateProfileCardDto | null) {
  const born =
    primary && primary.status !== "IGNORED" ? parseBirthYearMonth(primary.dateOfBirth) : null;
  if (!primary || !born) return null;
  const isGroom = primary.profileType === "GROOM";
  const label = isGroom ? "Born After My DOB" : "Born Before My DOB";
  return {
    label,
    summary: `${label} (${born.display})`,
    birth: {
      mode: "range" as const,
      startYearMonth: isGroom ? born.isoKey : "1947-08",
      endYearMonth: isGroom ? getMaxSelectableBirthYearMonth() : born.isoKey,
    },
  };
}

function describeFilters(view: MatchesView, quickFilterSummary?: string): string {
  const parts: string[] = [];
  if (view.isQuickFilter && quickFilterSummary) parts.push(quickFilterSummary);
  else if (view.birth.mode === "range") parts.push(describeBirthFilter(view.birth));
  if (view.entryType !== "all") {
    parts.push(view.entryType === "private" ? "Private Only" : "Matches Only");
  }
  if (view.linkage !== "all") {
    parts.push(view.linkage === "linked" ? "Linked Only" : "Unlinked Only");
  }
  return parts.join(" · ");
}

interface FilterFormProps {
  view: MatchesView;
  title: string;
  loading: boolean;
  initialError: string;
  onApply: (filters: Partial<MatchesView>, message: string) => Promise<string | null>;
  onClose: () => void;
}

function FilterForm({ view, title, loading, initialError, onApply, onClose }: FilterFormProps) {
  const custom = view.birth.mode === "range" && !view.isQuickFilter ? view.birth : null;
  const [entryType, setEntryType] = useState(view.entryType);
  const [linkage, setLinkage] = useState(view.linkage);
  const [hasRange, setHasRange] = useState(Boolean(custom));
  const [start, setStart] = useState(custom?.startYearMonth ?? "");
  const [end, setEnd] = useState(custom?.endYearMonth ?? "");
  const [error, setError] = useState(initialError);
  const latest = useMemo(() => getMaxSelectableBirthYearMonth(), []);
  const mixesPrivate = view.tab === "saved" || view.tab === "hidden";

  const findMistake = (): string => {
    const isMonth = (value: string) => /^\d{4}-\d{2}$/.test(value);
    if (!isMonth(start) || !isMonth(end)) {
      return "Please select both a From and To birth year/month.";
    }
    if (start > end) return "From year/month must be earlier than or equal to To year/month.";
    if (end > latest) {
      return `Birth year/month cannot be later than ${latest} (minimum age 18).`;
    }
    return "";
  };

  const apply = async (event: React.FormEvent) => {
    event.preventDefault();
    const mistake = hasRange ? findMistake() : "";
    setError(mistake);
    if (mistake) return;
    const problem = await onApply(
      {
        ...NO_FILTERS,
        entryType,
        linkage,
        ...(hasRange ? { birth: { mode: "range", startYearMonth: start, endYearMonth: end } } : {}),
      },
      "Applying filters..."
    );
    if (problem) setError(problem);
    else onClose();
  };

  const monthField = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void
  ) => (
    <div className={toolbar.filterField}>
      <label className={toolbar.filterLabel} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type="month"
        max={latest}
        className={toolbar.filterInput}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );

  return (
    <form
      id="matches-filter-popover"
      className={toolbar.filterPopover}
      onSubmit={apply}
      aria-label="Filter profiles"
      data-testid="matches-filter-popover"
    >
      <div className={toolbar.filterPopoverHeader}>
        <span className={toolbar.filterPopoverTitle}>{title}</span>
        <button
          type="button"
          className={toolbar.filterCloseBtn}
          aria-label="Close filter dropdown"
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {mixesPrivate && (
        <div className={toolbar.filterField}>
          <label className={toolbar.filterLabel} htmlFor="tab-entry-type-filter">
            Profile Category
          </label>
          <select
            id="tab-entry-type-filter"
            className={toolbar.filterSelect}
            value={entryType}
            onChange={(event) => setEntryType(event.target.value as MatchesView["entryType"])}
            data-testid="entry-type-filter-select"
          >
            <option value="all">
              {view.tab === "saved"
                ? "All (Saved Matches & Private)"
                : "All (Hidden Matches & Private)"}
            </option>
            <option value="matches">
              {view.tab === "saved" ? "Saved Matches Only" : "Hidden Matches Only"}
            </option>
            <option value="private">Private Profiles Only</option>
          </select>
        </div>
      )}

      {view.tab === "contacted" && (
        <div className={toolbar.filterField}>
          <label className={toolbar.filterLabel} htmlFor="contacted-linkage-filter">
            Account Status
          </label>
          <select
            id="contacted-linkage-filter"
            className={toolbar.filterSelect}
            value={linkage}
            onChange={(event) => setLinkage(event.target.value as MatchesView["linkage"])}
            data-testid="linkage-filter-select"
          >
            <option value="all">All Profiles</option>
            <option value="linked">Linked Accounts</option>
            <option value="unlinked">Unlinked Profiles</option>
          </select>
        </div>
      )}

      <label className={styles.checkboxRow} htmlFor="match-custom-range-toggle">
        <input
          id="match-custom-range-toggle"
          type="checkbox"
          checked={hasRange}
          onChange={(event) => {
            setHasRange(event.target.checked);
            setError("");
          }}
          data-testid="custom-range-checkbox"
        />
        <span>Custom Birth Year / Month Range</span>
      </label>
      {hasRange && (
        <div className={styles.filterRowPair} data-testid="custom-range-pickers">
          {monthField("match-range-start", "From (inclusive)", start, setStart)}
          {monthField("match-range-end", "To (inclusive)", end, setEnd)}
        </div>
      )}

      {error && (
        <p className={styles.filterError} role="alert">
          {error}
        </p>
      )}
      <div className={toolbar.filterActionsRow}>
        <button
          type="button"
          className={toolbar.filterBtnSecondary}
          disabled={loading}
          onClick={() => {
            onClose();
            void onApply(NO_FILTERS, "Loading all profiles...");
          }}
          data-testid="filter-show-all-btn"
        >
          Show All
        </button>
        <button
          type="submit"
          className={toolbar.filterBtnPrimary}
          disabled={loading}
          data-testid="filter-apply-btn"
        >
          Apply Filter
        </button>
      </div>
    </form>
  );
}

interface MatchesToolbarProps {
  view: MatchesView;
  counts: MatchTabCountsDto;
  primaryProfile: CandidateProfileCardDto | null;
  loading: boolean;
  filterError: string;
  addPrivateProfileHref: string;
  onSelectTab: (tab: MatchSectionTab) => void;
  /** Applies a change; answers what is wrong with it, or `null`. */
  onChange: (change: Partial<MatchesView>, message: string) => Promise<string | null>;
}

/** Tabs, filter, sort and search above the list. Opening the search hides everything else. */
export function MatchesToolbar({
  view,
  counts,
  primaryProfile,
  loading,
  filterError,
  addPrivateProfileHref,
  onSelectTab,
  onChange,
}: MatchesToolbarProps) {
  const { tab, sort } = view;
  const [openMenu, setOpenMenu] = useState<"filter" | "sort" | null>(null);
  const [searchExpanded, setSearchExpanded] = useState(false);
  const menusRef = useCloseOnOutsideClick(openMenu !== null, () => setOpenMenu(null));
  const quickFilter = useMemo(() => getQuickFilter(primaryProfile), [primaryProfile]);
  const texts = TAB_TEXTS[tab] ?? DEFAULT_TEXTS;
  const summary = describeFilters(view, quickFilter?.summary);
  const isFiltered = Boolean(summary) && !(view.isQuickFilter && summary === quickFilter?.summary);
  const isSorted = sort !== "default";
  const toggleMenu = (menu: "filter" | "sort") =>
    setOpenMenu((current) => (current === menu ? null : menu));

  // A new section starts with closed menus and the search bar put away.
  useResetOnChange(tab, () => {
    setOpenMenu(null);
    setSearchExpanded(false);
  });

  return (
    <div className={styles.stickyControlsBar} data-testid="matches-sticky-controls">
      {MATCHES_TABS.some(({ id }) => id === tab) && (
        <nav
          className={styles.sections}
          aria-label="Matches sections"
          data-testid="matches-tabs-row"
        >
          {MATCHES_TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={styles.section}
              aria-current={id === tab ? "page" : undefined}
              onClick={() => onSelectTab(id)}
            >
              <span>{label}</span>
              <span className={styles.sectionCount}>{counts[id]}</span>
            </button>
          ))}
        </nav>
      )}

      <div
        className={`${toolbar.listingToolbar} ${
          searchExpanded ? toolbar.listingToolbarSearchExpanded : ""
        }`}
        data-testid="matches-filter-search-row"
        data-search-expanded={searchExpanded}
      >
        {!searchExpanded && (
          <div className={toolbar.filterDropdownAnchor} ref={menusRef}>
            <button
              type="button"
              className={`${toolbar.filterToggleButton} ${
                isFiltered ? toolbar.filterToggleButtonActive : ""
              }`}
              aria-expanded={openMenu === "filter"}
              aria-controls="matches-filter-popover"
              data-testid="matches-filter-btn"
              data-filter-active={isFiltered}
              onClick={() => toggleMenu("filter")}
            >
              <Filter size={15} aria-hidden="true" />
              <span>Filter</span>
              {isFiltered && <span className={styles.activeFilterDot} aria-hidden="true" />}
            </button>

            <div className={styles.sortDropdownAnchor}>
              <button
                type="button"
                className={`${toolbar.filterToggleButton} ${
                  isSorted ? toolbar.filterToggleButtonActive : ""
                }`}
                aria-expanded={openMenu === "sort"}
                aria-haspopup="menu"
                aria-controls="matches-sort-popover"
                data-testid="matches-sort-btn"
                data-sort-active={isSorted}
                onClick={() => toggleMenu("sort")}
              >
                <ArrowUpDown size={15} aria-hidden="true" />
                <span>Sort</span>
              </button>
              {openMenu === "sort" && (
                <div
                  id="matches-sort-popover"
                  className={styles.sortPopover}
                  role="menu"
                  aria-label="Sort profiles"
                  data-testid="matches-sort-popover"
                >
                  {SORT_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={sort === option.id}
                      className={`${styles.sortOptionBtn} ${
                        sort === option.id ? styles.sortOptionBtnActive : ""
                      }`}
                      onClick={() => {
                        setOpenMenu(null);
                        void onChange(
                          { sort: option.id },
                          option.id === "default"
                            ? "Restoring default order..."
                            : "Sorting by latest private note..."
                        );
                      }}
                      data-testid={option.testId}
                    >
                      <span>{option.label}</span>
                      {sort === option.id && <Check size={14} aria-hidden="true" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {tab === "open" && quickFilter && (
              <button
                type="button"
                className={`${styles.quickFilterButton} ${
                  view.isQuickFilter ? toolbar.filterToggleButtonActive : ""
                }`}
                aria-pressed={view.isQuickFilter}
                disabled={loading}
                onClick={() =>
                  onChange(
                    view.isQuickFilter
                      ? { birth: ALL_BIRTH_DATES, isQuickFilter: false }
                      : { birth: quickFilter.birth, isQuickFilter: true },
                    view.isQuickFilter ? "Clearing filter..." : "Applying filter..."
                  )
                }
                data-testid="dob-quick-filter-btn"
              >
                {quickFilter.label}
              </button>
            )}

            {summary && (
              <span className={styles.activeFilterSummary} data-testid="active-filter-summary">
                {summary}
              </span>
            )}

            {openMenu === "filter" && (
              <FilterForm
                view={view}
                title={texts.filterTitle}
                loading={loading}
                initialError={filterError}
                onApply={onChange}
                onClose={() => setOpenMenu(null)}
              />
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
            activeQuery={view.search}
            expanded={searchExpanded}
            onExpandedChange={(expanded) => {
              setSearchExpanded(expanded);
              if (expanded) setOpenMenu(null);
            }}
            disabled={loading}
            placeholder={texts.search}
            ariaLabel={`Search ${tab} profiles`}
            onSubmitSearch={(search) =>
              onChange({ search }, `Searching profiles for "${search}"...`)
            }
            onClearSearch={() => onChange({ search: "" }, "Loading profiles...")}
            testIdPrefix={`tab-search-${tab}`}
          />
        </div>

        {!searchExpanded && tab === "saved" && (
          <div className={styles.toolbarRightActions}>
            <Link
              href={addPrivateProfileHref}
              className={styles.addPrivateProfileBtn}
              data-testid="add-private-profile-btn"
            >
              <Plus size={15} aria-hidden="true" />
              Add Private Profile
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

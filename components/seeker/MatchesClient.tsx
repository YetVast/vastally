"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Filter,
  Heart,
  Info,
  Loader2,
  Pencil,
  PhoneCall,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { describeBirthFilter } from "@/lib/seeker/match-filters";
import type {
  AllianceActionType,
  AllianceTimelineEntry,
  BirthFilterMode,
  BirthYearMonthFilter,
  CandidateProfileCardDto,
  CutoffDirection,
  MatchesResponseDto,
  MatchListItemDto,
  MatchSectionTab,
  MatchTabCountsDto,
} from "@/types/alliance";
import { AllianceActivityPanel } from "./AllianceActivityPanel";
import { ProfileViewModal } from "./ProfileViewModal";
import { SeekerProfileView } from "./SeekerProfileView";
import styles from "./MatchesClient.module.css";

interface MatchesClientProps {
  unitDisplayName: string;
  apiBasePath: string;
  matchesBasePath: string;
  myProfileHref: string;
  addProfileHref: string;
  editBioDataPrefix?: string;
  initialData: MatchesResponseDto;
  actionCsrfToken: string;
  commentCsrfToken: string;
  profileStatusCsrfToken?: string;
}

/**
 * Matches page tab row shows ONLY:
 * 1. Open Profiles
 * 2. Received Interests
 * 3. Sent Interest
 *
 * Contacted, Saved Profiles, and Hidden Profiles are navigated exclusively via
 * their permanent Navbar options.
 */
const MATCH_TABS: Array<{
  id: Extract<MatchSectionTab, "open" | "received" | "sent">;
  firstWord: string;
  secondWord: string;
  fullLabel: string;
}> = [
  { id: "open", firstWord: "Open", secondWord: "Profiles", fullLabel: "Open Profiles" },
  {
    id: "received",
    firstWord: "Received",
    secondWord: "Interests",
    fullLabel: "Received Interests",
  },
  { id: "sent", firstWord: "Sent", secondWord: "Interest", fullLabel: "Sent Interest" },
];

const SECTION_META: Record<MatchSectionTab, { title: string; subtitle: string }> = {
  open: { title: "Open Profiles", subtitle: "Eligible matches based on your active primary profile." },
  received: { title: "Received Interests", subtitle: "Interests received from verified Seeker accounts." },
  sent: { title: "Sent Interest", subtitle: "Interests you have sent to verified Seeker accounts." },
  contacted: {
    title: "Contacted",
    subtitle: "Profiles you have contacted through accepted interests or available contact details.",
  },
  saved: {
    title: "Saved Profiles",
    subtitle: "Your private shortlist and personal candidate profiles.",
  },
  hidden: {
    title: "Hidden Profiles",
    subtitle: "Profiles hidden only from your account. Click Unhide to restore eligibility.",
  },
};

const EMPTY_COUNTS: MatchTabCountsDto = {
  open: 0,
  received: 0,
  contacted: 0,
  sent: 0,
  saved: 0,
  hidden: 0,
};

function notifyNavbarTab(tab: MatchSectionTab) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("vmv:matches-tab-change", { detail: { tab } }));
}

export function MatchesClient({
  unitDisplayName,
  apiBasePath,
  matchesBasePath,
  myProfileHref,
  addProfileHref,
  editBioDataPrefix,
  initialData,
  actionCsrfToken,
  commentCsrfToken,
  profileStatusCsrfToken,
}: MatchesClientProps) {
  const resolvedEditPrefix =
    editBioDataPrefix ?? matchesBasePath.replace(/\/matches$/, "/editBioData");

  const [activeTab, setActiveTab] = useState<MatchSectionTab>(initialData.tab);
  const [primaryProfile, setPrimaryProfile] = useState<CandidateProfileCardDto | null>(
    initialData.primaryProfile
  );
  const [defaultFilter, setDefaultFilter] = useState<BirthYearMonthFilter | null>(
    initialData.defaultFilter
  );
  const [appliedFilter, setAppliedFilter] = useState<BirthYearMonthFilter>(
    initialData.appliedFilter
  );
  const [items, setItems] = useState<MatchListItemDto[]>(initialData.items);
  const [counts, setCounts] = useState<MatchTabCountsDto>({
    ...EMPTY_COUNTS,
    ...initialData.counts,
  });
  const [ownProfilesCount, setOwnProfilesCount] = useState<number>(
    initialData.allOwnProfilesCount
  );

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  const filterAnchorRef = useRef<HTMLDivElement>(null);

  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  // Shared Profile View modal state
  const [modalProfileId, setModalProfileId] = useState<string | null>(null);

  // Track primary profile ID so switching primary profile ALWAYS clears stale custom filters
  const lastPrimaryProfileIdRef = useRef<string | null>(
    initialData.primaryProfile?.profileId ?? null
  );

  // Birth year/month filter draft controls
  const [filterMode, setFilterMode] = useState<BirthFilterMode>(
    initialData.appliedFilter.mode === "range"
      ? "range"
      : initialData.appliedFilter.mode === "all"
        ? "all"
        : "cutoff"
  );
  const [cutoffDir, setCutoffDir] = useState<CutoffDirection>(
    initialData.appliedFilter.direction ??
      initialData.defaultFilter?.direction ??
      "before"
  );
  const [cutoffYm, setCutoffYm] = useState<string>(
    initialData.appliedFilter.cutoffYearMonth ??
      initialData.defaultFilter?.cutoffYearMonth ??
      ""
  );
  const [rangeStartYm, setRangeStartYm] = useState<string>(
    initialData.appliedFilter.startYearMonth ?? ""
  );
  const [rangeEndYm, setRangeEndYm] = useState<string>(
    initialData.appliedFilter.endYearMonth ?? ""
  );
  const [filterError, setFilterError] = useState<string>(initialData.filterError || "");
  const [filterIsCustom, setFilterIsCustom] = useState<boolean>(false);

  useEffect(() => {
    notifyNavbarTab(activeTab);
  }, [activeTab]);

  useEffect(() => {
    if (!filterDropdownOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        filterAnchorRef.current &&
        event.target instanceof Node &&
        !filterAnchorRef.current.contains(event.target)
      ) {
        setFilterDropdownOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFilterDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [filterDropdownOpen]);

  const applyDefaultFilterDraft = useCallback(
    (nextDefault: BirthYearMonthFilter | null) => {
      setRangeStartYm("");
      setRangeEndYm("");
      if (nextDefault) {
        setFilterMode("cutoff");
        setCutoffDir(nextDefault.direction ?? "before");
        setCutoffYm(nextDefault.cutoffYearMonth ?? "");
      } else {
        setFilterMode("all");
        setCutoffYm("");
      }
    },
    []
  );

  const buildFilterQuery = useCallback(
    (tab: MatchSectionTab, filter: BirthYearMonthFilter | "default") => {
      const sp = new URLSearchParams();
      sp.set("tab", tab);
      if (filter === "default" || filter.mode === "default") {
        sp.set("filterMode", "default");
      } else if (filter.mode === "all") {
        sp.set("filterMode", "all");
      } else if (filter.mode === "cutoff") {
        sp.set("filterMode", "cutoff");
        if (filter.direction) sp.set("cutoffDir", filter.direction);
        if (filter.cutoffYearMonth) sp.set("cutoff", filter.cutoffYearMonth);
      } else if (filter.mode === "range") {
        sp.set("filterMode", "range");
        if (filter.startYearMonth) sp.set("start", filter.startYearMonth);
        if (filter.endYearMonth) sp.set("end", filter.endYearMonth);
      }
      return sp.toString();
    },
    []
  );

  const fetchMatches = useCallback(
    async (
      tab: MatchSectionTab,
      filter: BirthYearMonthFilter | "default",
      options?: { isCustomOverride?: boolean }
    ): Promise<boolean> => {
      setLoading(true);
      setErrorMessage("");
      try {
        const qs = buildFilterQuery(tab, filter);
        const res = await fetch(`${apiBasePath}/matches?${qs}`, { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as Partial<MatchesResponseDto> & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data?.error || "Unable to load matches.");
        }
        const nextPrimaryId = data.primaryProfile?.profileId ?? null;
        const primaryChanged = nextPrimaryId !== lastPrimaryProfileIdRef.current;
        if (primaryChanged) {
          lastPrimaryProfileIdRef.current = nextPrimaryId;
          setFilterIsCustom(false);
          applyDefaultFilterDraft(data.defaultFilter ?? null);
        }

        setActiveTab(data.tab || tab);
        setPrimaryProfile(data.primaryProfile ?? null);
        setDefaultFilter(data.defaultFilter ?? null);
        setAppliedFilter(data.appliedFilter ?? { mode: "all" });
        setItems(data.items ?? []);
        setCounts({ ...EMPTY_COUNTS, ...(data.counts ?? {}) });
        setOwnProfilesCount(data.allOwnProfilesCount ?? 0);
        setFilterError(data.filterError || "");

        const useCustom = !primaryChanged && (options?.isCustomOverride ?? filterIsCustom);
        if (!useCustom && data.defaultFilter) {
          applyDefaultFilterDraft(data.defaultFilter);
        }
        return !data.filterError;
      } catch (err) {
        setErrorMessage((err as Error).message || "Unable to load matches.");
        return false;
      } finally {
        setLoading(false);
      }
    },
    [apiBasePath, applyDefaultFilterDraft, buildFilterQuery, filterIsCustom]
  );

  // Sync tab, data, and dynamic default filter when SSR props change (e.g. navbar navigation
  // or returning after switching Primary profile in My Profile).
  useEffect(() => {
    const nextPrimaryId = initialData.primaryProfile?.profileId ?? null;
    const primaryChanged = nextPrimaryId !== lastPrimaryProfileIdRef.current;
    if (primaryChanged) {
      lastPrimaryProfileIdRef.current = nextPrimaryId;
      setFilterIsCustom(false);
    }

    setActiveTab(initialData.tab);
    setPrimaryProfile(initialData.primaryProfile);
    setDefaultFilter(initialData.defaultFilter);
    setAppliedFilter(initialData.appliedFilter);
    setItems(initialData.items);
    setCounts({ ...EMPTY_COUNTS, ...initialData.counts });
    setOwnProfilesCount(initialData.allOwnProfilesCount);
    setFilterError(initialData.filterError || "");
    setModalProfileId(null);

    if (primaryChanged || (!filterIsCustom && initialData.defaultFilter)) {
      applyDefaultFilterDraft(initialData.defaultFilter);
    }
    notifyNavbarTab(initialData.tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    initialData.tab,
    initialData.items,
    initialData.primaryProfile?.profileId,
    initialData.defaultFilter?.cutoffYearMonth,
    initialData.defaultFilter?.direction,
  ]);

  const handleTabSelect = async (tab: MatchSectionTab) => {
    setMobileMenuOpen(false);
    setStatusMessage("");
    setModalProfileId(null);
    setActiveTab(tab);
    notifyNavbarTab(tab);
    await fetchMatches(tab, filterIsCustom ? appliedFilter : "default");
  };

  const handleApplyFilter = async (e: React.FormEvent) => {
    e.preventDefault();
    setFilterError("");
    setStatusMessage("");

    if (filterMode === "all") {
      setFilterIsCustom(true);
      const ok = await fetchMatches(activeTab, { mode: "all" }, { isCustomOverride: true });
      if (ok) setFilterDropdownOpen(false);
      return;
    }

    if (filterMode === "cutoff") {
      if (!/^\d{4}-\d{2}$/.test(cutoffYm)) {
        setFilterError("Please select a valid cutoff birth year and month.");
        return;
      }
      const next: BirthYearMonthFilter = {
        mode: "cutoff",
        direction: cutoffDir,
        cutoffYearMonth: cutoffYm,
      };
      setFilterIsCustom(true);
      const ok = await fetchMatches(activeTab, next, { isCustomOverride: true });
      if (ok) setFilterDropdownOpen(false);
      return;
    }

    if (filterMode === "range") {
      if (!/^\d{4}-\d{2}$/.test(rangeStartYm) || !/^\d{4}-\d{2}$/.test(rangeEndYm)) {
        setFilterError("Please select both a start and end year/month.");
        return;
      }
      if (rangeStartYm > rangeEndYm) {
        setFilterError(
          "Start year/month must be earlier than or equal to the end year/month."
        );
        return;
      }
      const next: BirthYearMonthFilter = {
        mode: "range",
        startYearMonth: rangeStartYm,
        endYearMonth: rangeEndYm,
      };
      setFilterIsCustom(true);
      const ok = await fetchMatches(activeTab, next, { isCustomOverride: true });
      if (ok) setFilterDropdownOpen(false);
    }
  };

  const handleResetFilter = async () => {
    setFilterError("");
    setFilterIsCustom(false);
    applyDefaultFilterDraft(defaultFilter);
    const ok = await fetchMatches(activeTab, "default", { isCustomOverride: false });
    if (ok) setFilterDropdownOpen(false);
  };

  const handleAction = async (
    action: AllianceActionType,
    targetProfile: CandidateProfileCardDto,
    options?: { openModalAfterContact?: boolean }
  ) => {
    if (!primaryProfile || busyKey) return;
    const key = `${action}:${targetProfile.profileId}`;
    setBusyKey(key);
    setErrorMessage("");
    setStatusMessage("");

    try {
      const res = await fetch(`${apiBasePath}/alliances/action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": actionCsrfToken,
        },
        body: JSON.stringify({
          action,
          actorProfileId: primaryProfile.profileId,
          targetProfileId: targetProfile.profileId,
          csrfToken: actionCsrfToken,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Unable to complete action.");
      }

      const actionFeedback: Record<AllianceActionType, string> = {
        SEND_INTEREST: `Interest sent to ${targetProfile.fullName}.`,
        ACCEPT_INTEREST: `Interest accepted for ${targetProfile.fullName}. Contact is now enabled.`,
        CANCEL_INTEREST: `Pending interest cancelled for ${targetProfile.fullName}.`,
        SAVE: `${targetProfile.fullName} saved privately to Saved Profiles.`,
        UNSAVE: `${targetProfile.fullName} removed from Saved Profiles.`,
        HIDE: `${targetProfile.fullName} moved to Hidden Profiles.`,
        UNHIDE: `${targetProfile.fullName} restored from Hidden Profiles.`,
        CONTACT: `Contact recorded for ${targetProfile.fullName}.`,
      };
      setStatusMessage(actionFeedback[action]);

      if (action === "HIDE" || action === "UNHIDE") {
        setModalProfileId(null);
      }

      await fetchMatches(activeTab, filterIsCustom ? appliedFilter : "default");

      if (action === "CONTACT" && options?.openModalAfterContact) {
        setModalProfileId(targetProfile.profileId);
      }
    } catch (err) {
      setErrorMessage((err as Error).message || "Unable to complete action.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeletePrivateProfile = async (profile: CandidateProfileCardDto) => {
    if (busyKey || !profileStatusCsrfToken) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Delete private profile "${profile.fullName}"?`)
    ) {
      return;
    }
    setBusyKey(`DELETE:${profile.profileId}`);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const res = await fetch(
        `${apiBasePath}/seekers/${encodeURIComponent(profile.profileId)}`,
        {
          method: "DELETE",
          headers: {
            "x-csrf-token": profileStatusCsrfToken,
          },
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Unable to delete private profile.");
      }
      setModalProfileId(null);
      setStatusMessage(`Private profile "${profile.fullName}" deleted.`);
      await fetchMatches(activeTab, filterIsCustom ? appliedFilter : "default");
    } catch (err) {
      setErrorMessage((err as Error).message || "Unable to delete private profile.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleCommentsUpdated = (
    allianceId: string,
    nextPrivateEntries: AllianceTimelineEntry[]
  ) => {
    setItems((prev) =>
      prev.map((item) =>
        item.alliance?.allianceId === allianceId
          ? {
              ...item,
              alliance: {
                ...item.alliance,
                myPrivateEntries: nextPrivateEntries,
              },
            }
          : item
      )
    );
  };

  const isMatchesTabSection =
    activeTab === "open" || activeTab === "received" || activeTab === "sent";
  const currentTabMeta =
    MATCH_TABS.find((t) => t.id === activeTab) || MATCH_TABS[0]!;
  const currentSectionMeta = SECTION_META[activeTab];

  const modalItem = modalProfileId
    ? items.find((i) => i.profile.profileId === modalProfileId) ?? null
    : null;

  const renderPrimaryContactOrInterest = (
    profile: CandidateProfileCardDto,
    isLinked: boolean,
    contactEnabled: boolean,
    isContacted: boolean,
    isBusy: boolean,
    context: "open" | "saved" | "hidden"
  ) => {
    if (isLinked) {
      if (context === "hidden") {
        if (isContacted) {
          return (
            <span
              className={styles.contactedStatusBadge}
              aria-disabled="true"
              data-testid="contacted-status-badge"
            >
              <PhoneCall size={14} aria-hidden="true" />
              Contacted
            </span>
          );
        }
        if (contactEnabled) {
          return (
            <button
              type="button"
              className={styles.actionBtnPrimary}
              disabled={isBusy}
              onClick={() => handleAction("CONTACT", profile, { openModalAfterContact: true })}
            >
              <PhoneCall size={14} aria-hidden="true" />
              Contact
            </button>
          );
        }
        return null;
      }

      return (
        <button
          type="button"
          className={styles.actionBtnPrimary}
          disabled={isBusy}
          onClick={() => handleAction("SEND_INTEREST", profile)}
        >
          <Heart size={14} aria-hidden="true" />
          Send Interest
        </button>
      );
    }

    // Unlinked candidate profile: NEVER show Send Interest!
    if (isContacted) {
      return (
        <span
          className={styles.contactedStatusBadge}
          aria-disabled="true"
          data-testid="contacted-status-badge"
        >
          <PhoneCall size={14} aria-hidden="true" />
          Contacted
        </span>
      );
    }
    if (profile.hasAvailableContactInfo) {
      return (
        <button
          type="button"
          className={styles.actionBtnPrimary}
          disabled={isBusy}
          onClick={() => handleAction("CONTACT", profile, { openModalAfterContact: true })}
        >
          <PhoneCall size={14} aria-hidden="true" />
          Contact
        </button>
      );
    }
    return (
      <span
        className={styles.noContactNote}
        role="status"
        data-testid="no-contact-info-note"
      >
        <Info size={13} aria-hidden="true" />
        No contact info available
      </span>
    );
  };

  const renderSectionActions = (item: MatchListItemDto) => {
    const { profile, alliance } = item;
    const isPrivate = Boolean(item.isPrivateProfile || profile.isPrivateProfile);
    const isLinked = Boolean(profile.hasLinkedAccount);
    const isSaved = Boolean(alliance?.mySaved);
    const interestState = alliance?.interestState ?? "NONE";
    const contactEnabled = Boolean(alliance?.contactEnabled || interestState === "ACCEPTED");
    const isContacted = Boolean(alliance?.contacted);
    const isBusy = Boolean(busyKey);

    if (isPrivate) {
      return (
        <>
          <Link
            href={`${resolvedEditPrefix}/${encodeURIComponent(profile.profileId)}?from=saved`}
            className={styles.actionBtnPrimary}
          >
            <Pencil size={14} aria-hidden="true" />
            Edit Bio-Data
          </Link>
          <button
            type="button"
            className={styles.actionBtnDanger}
            disabled={isBusy}
            onClick={() => handleDeletePrivateProfile(profile)}
          >
            <Trash2 size={14} aria-hidden="true" />
            Delete
          </button>
        </>
      );
    }

    if (activeTab === "hidden") {
      return (
        <>
          <button
            type="button"
            className={styles.actionBtnPrimary}
            disabled={isBusy}
            onClick={() => handleAction("UNHIDE", profile)}
            data-testid="unhide-profile-btn"
          >
            <Eye size={14} aria-hidden="true" />
            Unhide
          </button>
          {renderPrimaryContactOrInterest(
            profile,
            isLinked,
            contactEnabled,
            isContacted,
            isBusy,
            "hidden"
          )}
        </>
      );
    }

    if (activeTab === "open") {
      return (
        <>
          {renderPrimaryContactOrInterest(
            profile,
            isLinked,
            contactEnabled,
            isContacted,
            isBusy,
            "open"
          )}
          <button
            type="button"
            className={styles.actionBtnSecondary}
            disabled={isBusy}
            onClick={() => handleAction(isSaved ? "UNSAVE" : "SAVE", profile)}
          >
            {isSaved ? (
              <>
                <BookmarkCheck size={14} aria-hidden="true" />
                Unsave
              </>
            ) : (
              <>
                <Bookmark size={14} aria-hidden="true" />
                Save
              </>
            )}
          </button>
          <button
            type="button"
            className={styles.actionBtnDanger}
            disabled={isBusy}
            onClick={() => handleAction("HIDE", profile)}
          >
            <EyeOff size={14} aria-hidden="true" />
            Hide
          </button>
        </>
      );
    }

    if (activeTab === "received") {
      return (
        <>
          {interestState === "ACCEPTED" ? (
            <span className={styles.acceptedHintBadge}>
              <Check size={13} aria-hidden="true" />
              Accepted · Contact Enabled
            </span>
          ) : (
            <button
              type="button"
              className={styles.actionBtnSuccess}
              disabled={isBusy}
              onClick={() => handleAction("ACCEPT_INTEREST", profile)}
            >
              <Check size={14} aria-hidden="true" />
              Accept Interest
            </button>
          )}
          {interestState === "ACCEPTED" && !isContacted && (
            <button
              type="button"
              className={styles.actionBtnPrimary}
              disabled={isBusy}
              onClick={() => handleAction("CONTACT", profile, { openModalAfterContact: true })}
            >
              <PhoneCall size={14} aria-hidden="true" />
              Contact
            </button>
          )}
          <button
            type="button"
            className={styles.actionBtnSecondary}
            disabled={isBusy}
            onClick={() => handleAction(isSaved ? "UNSAVE" : "SAVE", profile)}
          >
            {isSaved ? (
              <>
                <BookmarkCheck size={14} aria-hidden="true" />
                Unsave
              </>
            ) : (
              <>
                <Bookmark size={14} aria-hidden="true" />
                Save
              </>
            )}
          </button>
          <button
            type="button"
            className={styles.actionBtnDanger}
            disabled={isBusy}
            onClick={() => handleAction("HIDE", profile)}
          >
            <EyeOff size={14} aria-hidden="true" />
            Hide
          </button>
        </>
      );
    }

    if (activeTab === "sent") {
      return (
        <>
          {interestState === "SENT" && (
            <button
              type="button"
              className={styles.actionBtnDanger}
              disabled={isBusy}
              onClick={() => handleAction("CANCEL_INTEREST", profile)}
            >
              <XCircle size={14} aria-hidden="true" />
              Cancel Interest
            </button>
          )}
          <button
            type="button"
            className={styles.actionBtnSecondary}
            disabled={isBusy}
            onClick={() => handleAction(isSaved ? "UNSAVE" : "SAVE", profile)}
          >
            {isSaved ? (
              <>
                <BookmarkCheck size={14} aria-hidden="true" />
                Unsave
              </>
            ) : (
              <>
                <Bookmark size={14} aria-hidden="true" />
                Save
              </>
            )}
          </button>
          {isContacted ? (
            <span
              className={styles.contactedStatusBadge}
              aria-disabled="true"
              data-testid="contacted-status-badge"
            >
              <PhoneCall size={14} aria-hidden="true" />
              Contacted
            </span>
          ) : (
            <button
              type="button"
              className={styles.actionBtnPrimary}
              disabled={isBusy || !contactEnabled}
              title={
                contactEnabled
                  ? "Mark contact initiated"
                  : "Contact is enabled after interest is accepted"
              }
              onClick={() => handleAction("CONTACT", profile, { openModalAfterContact: true })}
            >
              <PhoneCall size={14} aria-hidden="true" />
              Contact
            </button>
          )}
        </>
      );
    }

    if (activeTab === "saved") {
      return (
        <>
          {!isLinked || interestState === "NONE" || interestState === "CANCELLED"
            ? renderPrimaryContactOrInterest(
                profile,
                isLinked,
                contactEnabled,
                isContacted,
                isBusy,
                "saved"
              )
            : null}
          <button
            type="button"
            className={styles.actionBtnSecondary}
            disabled={isBusy}
            onClick={() => handleAction("UNSAVE", profile)}
          >
            <BookmarkCheck size={14} aria-hidden="true" />
            Remove from Saved
          </button>
          <button
            type="button"
            className={styles.actionBtnDanger}
            disabled={isBusy}
            onClick={() => handleAction("HIDE", profile)}
          >
            <EyeOff size={14} aria-hidden="true" />
            Hide
          </button>
        </>
      );
    }

    // Contacted: Contacted is strictly a non-clickable status badge!
    return (
      <>
        <span
          className={styles.contactedStatusBadge}
          role="status"
          aria-label="Contacted"
          data-testid="contacted-status-badge"
        >
          <PhoneCall size={14} aria-hidden="true" />
          Contacted
        </span>
        <button
          type="button"
          className={styles.actionBtnSecondary}
          disabled={isBusy}
          onClick={() => handleAction(isSaved ? "UNSAVE" : "SAVE", profile)}
        >
          {isSaved ? (
            <>
              <BookmarkCheck size={14} aria-hidden="true" />
              Unsave
            </>
          ) : (
            <>
              <Bookmark size={14} aria-hidden="true" />
              Save
            </>
          )}
        </button>
        <button
          type="button"
          className={styles.actionBtnDanger}
          disabled={isBusy}
          onClick={() => handleAction("HIDE", profile)}
        >
          <EyeOff size={14} aria-hidden="true" />
          Hide
        </button>
      </>
    );
  };

  const privateProfileHref = `${addProfileHref}${addProfileHref.includes("?") ? "&" : "?"}mode=private`;

  return (
    <div className={styles.container} aria-label={`Matches in ${unitDisplayName}`}>
      {isMatchesTabSection ? (
        <>
          {/* Matches page tabs: strictly Open Profiles | Received Interests | Sent Interest */}
          <nav className={styles.tabBarDesktop} aria-label="Matches sections">
            {MATCH_TABS.map((t) => {
              const isActive = t.id === activeTab;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`${styles.tabLink} ${isActive ? styles.tabLinkActive : ""}`}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => handleTabSelect(t.id)}
                >
                  <span>
                    {t.firstWord}
                    {t.secondWord ? (
                      <span className={styles.tabSecondWord}> {t.secondWord}</span>
                    ) : null}
                  </span>
                  <span className={styles.tabCount}>{counts[t.id]}</span>
                </button>
              );
            })}
          </nav>

          {/* Narrow mobile dropdown displaying strictly the 3 Matches tabs */}
          <div className={styles.tabDropdownMobile}>
            <button
              type="button"
              className={styles.tabDropdownButton}
              aria-expanded={mobileMenuOpen}
              aria-haspopup="menu"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              data-testid="matches-mobile-dropdown-btn"
            >
              <span>
                {currentTabMeta.fullLabel} ({counts[currentTabMeta.id]})
              </span>
              <ChevronDown size={17} aria-hidden="true" />
            </button>

            {mobileMenuOpen && (
              <div className={styles.tabDropdownMenu} role="menu" aria-label="Matches options">
                {MATCH_TABS.map((t) => {
                  const isActive = t.id === activeTab;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="menuitem"
                      className={`${styles.tabDropdownOption} ${
                        isActive ? styles.tabDropdownOptionActive : ""
                      }`}
                      onClick={() => handleTabSelect(t.id)}
                    >
                      <span>{t.fullLabel}</span>
                      <span>{counts[t.id]}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        /* Standalone section header for Contacted, Saved Profiles, and Hidden Profiles */
        <div className={styles.standaloneHeader} data-testid={`section-header-${activeTab}`}>
          <div className={styles.standaloneHeaderLeft}>
            <div className={styles.standaloneIconWrap} aria-hidden="true">
              {activeTab === "contacted" ? (
                <PhoneCall size={18} />
              ) : activeTab === "saved" ? (
                <Bookmark size={18} />
              ) : (
                <EyeOff size={18} />
              )}
            </div>
            <div>
              <h1 className={styles.standaloneTitle}>
                {currentSectionMeta.title}{" "}
                <span className={styles.standaloneCount}>{counts[activeTab]}</span>
              </h1>
              <p className={styles.standaloneSubtitle}>{currentSectionMeta.subtitle}</p>
            </div>
          </div>
        </div>
      )}

      {/* Compact Listing Toolbar: Filter dropdown (omitted on Hidden so all hidden items stay findable) + Add Private Profile */}
      {activeTab !== "hidden" && (
        <div className={styles.listingToolbar}>
          <div className={styles.filterDropdownAnchor} ref={filterAnchorRef}>
            <button
              type="button"
              className={`${styles.filterToggleButton} ${
                filterIsCustom ? styles.filterToggleButtonActive : ""
              }`}
              aria-expanded={filterDropdownOpen}
              aria-controls="matches-filter-popover"
              data-testid="matches-filter-btn"
              data-filter-active={filterIsCustom ? "true" : "false"}
              onClick={() => setFilterDropdownOpen((prev) => !prev)}
            >
              <Filter size={15} aria-hidden="true" />
              <span>Filter</span>
              {filterIsCustom && (
                <span className={styles.activeFilterDot} aria-hidden="true" />
              )}
            </button>

            <span className={styles.activeFilterSummary}>
              {describeBirthFilter(appliedFilter)}
              {filterIsCustom ? " (custom)" : ""}
            </span>

            {filterDropdownOpen && (
              <form
                id="matches-filter-popover"
                className={styles.filterPopover}
                onSubmit={handleApplyFilter}
                aria-label="Filter matches by birth year and month"
                data-testid="matches-filter-popover"
              >
                <div className={styles.filterPopoverHeader}>
                  <span className={styles.filterPopoverTitle}>
                    Birth Year / Month Filter
                  </span>
                  <button
                    type="button"
                    className={styles.filterCloseBtn}
                    aria-label="Close filter dropdown"
                    onClick={() => setFilterDropdownOpen(false)}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>

                <div className={styles.filterFieldsStack}>
                  <div className={styles.filterField}>
                    <label className={styles.filterLabel} htmlFor="match-filter-mode">
                      Mode
                    </label>
                    <select
                      id="match-filter-mode"
                      className={styles.filterSelect}
                      value={filterMode}
                      onChange={(e) => {
                        setFilterMode(e.target.value as BirthFilterMode);
                        setFilterError("");
                      }}
                    >
                      <option value="cutoff">Cutoff (Before / After)</option>
                      <option value="range">Custom Range</option>
                      <option value="all">Show All</option>
                    </select>
                  </div>

                  {filterMode === "cutoff" && (
                    <div className={styles.filterRowPair}>
                      <div className={styles.filterField}>
                        <label className={styles.filterLabel} htmlFor="match-cutoff-dir">
                          Condition
                        </label>
                        <select
                          id="match-cutoff-dir"
                          className={styles.filterSelect}
                          value={cutoffDir}
                          onChange={(e) => setCutoffDir(e.target.value as CutoffDirection)}
                        >
                          <option value="before">Born before</option>
                          <option value="after">Born after</option>
                        </select>
                      </div>
                      <div className={styles.filterField}>
                        <label className={styles.filterLabel} htmlFor="match-cutoff-ym">
                          Year / Month
                        </label>
                        <input
                          id="match-cutoff-ym"
                          type="month"
                          className={styles.filterInput}
                          value={cutoffYm}
                          onChange={(e) => setCutoffYm(e.target.value)}
                        />
                      </div>
                    </div>
                  )}

                  {filterMode === "range" && (
                    <div className={styles.filterRowPair}>
                      <div className={styles.filterField}>
                        <label className={styles.filterLabel} htmlFor="match-range-start">
                          From (inclusive)
                        </label>
                        <input
                          id="match-range-start"
                          type="month"
                          className={styles.filterInput}
                          value={rangeStartYm}
                          onChange={(e) => setRangeStartYm(e.target.value)}
                        />
                      </div>
                      <div className={styles.filterField}>
                        <label className={styles.filterLabel} htmlFor="match-range-end">
                          To (inclusive)
                        </label>
                        <input
                          id="match-range-end"
                          type="month"
                          className={styles.filterInput}
                          value={rangeEndYm}
                          onChange={(e) => setRangeEndYm(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {filterError && (
                  <p className={styles.filterError} role="alert">
                    {filterError}
                  </p>
                )}

                <div className={styles.filterActionsRow}>
                  <button
                    type="button"
                    className={styles.filterBtnSecondary}
                    disabled={loading}
                    onClick={handleResetFilter}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    Reset to Default
                  </button>
                  <button
                    type="submit"
                    className={styles.filterBtnPrimary}
                    disabled={loading}
                  >
                    Apply Filter
                  </button>
                </div>
              </form>
            )}
          </div>

          {activeTab === "saved" && (
            <Link
              href={privateProfileHref}
              className={styles.addPrivateProfileBtn}
              data-testid="add-private-profile-btn"
            >
              <Plus size={15} aria-hidden="true" />
              Add Private Profile
            </Link>
          )}
        </div>
      )}

      {statusMessage && (
        <div className={`${styles.banner} ${styles.bannerSuccess}`} role="status">
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className={`${styles.banner} ${styles.bannerError}`} role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Content Area */}
      {loading ? (
        <div className={styles.loadingCard} role="status">
          <Loader2 size={24} color="var(--primary)" aria-hidden="true" />
          <span>Loading {currentSectionMeta.title}...</span>
        </div>
      ) : activeTab !== "saved" && ownProfilesCount === 0 ? (
        <div className={styles.emptyCard}>
          <Sparkles size={32} color="var(--primary)" aria-hidden="true" />
          <h2 className={styles.emptyTitle}>Create a profile to start matching</h2>
          <p style={{ margin: 0, maxWidth: "460px" }}>
            Matching operates on candidate profiles. Add a Bride or Groom profile under
            your account and designate it as Primary to view eligible matches.
          </p>
          <Link href={addProfileHref} className={styles.primaryLinkBtn}>
            Add Profile
          </Link>
        </div>
      ) : activeTab !== "saved" && !primaryProfile ? (
        <div className={styles.emptyCard}>
          <AlertCircle size={32} color="var(--primary)" aria-hidden="true" />
          <h2 className={styles.emptyTitle}>No active primary profile</h2>
          <p style={{ margin: 0, maxWidth: "480px" }}>
            You have {ownProfilesCount} registered{" "}
            {ownProfilesCount === 1 ? "profile" : "profiles"}, but{" "}
            {ownProfilesCount === 1 ? "it is" : "none are"} currently eligible to be set
            as Primary (for example, deactivated or ignored profiles cannot be used for
            matching). Reactivate a profile in My Profile or add a new active profile.
          </p>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", justifyContent: "center" }}>
            <Link href={myProfileHref} className={styles.primaryLinkBtn}>
              Go to My Profile
            </Link>
            <Link href={addProfileHref} className={styles.filterBtnSecondary}>
              Add Profile
            </Link>
          </div>
        </div>
      ) : items.length === 0 ? (
        <div className={styles.emptyCard}>
          <h2 className={styles.emptyTitle}>No profiles in {currentSectionMeta.title}</h2>
          <p style={{ margin: 0, maxWidth: "460px" }}>
            {activeTab === "saved"
              ? "Save profiles from Open Profiles or click Add Private Profile to keep personal candidate notes visible only to you."
              : activeTab === "hidden"
                ? "Profiles you hide from Open Profiles or Saved will appear here. Only you can see your hidden profiles, and you can restore them anytime with Unhide."
                : activeTab === "contacted"
                  ? "Profiles you contact through an accepted interest or available contact details will appear here."
                  : "Try adjusting or resetting your birth year/month filter, or check another Matches section."}
          </p>
          {activeTab === "saved" ? (
            <Link href={privateProfileHref} className={styles.primaryLinkBtn}>
              <Plus size={15} aria-hidden="true" />
              Add Private Profile
            </Link>
          ) : (
            <button
              type="button"
              className={styles.filterBtnSecondary}
              onClick={() => handleTabSelect("open")}
            >
              Browse Open Profiles
            </button>
          )}
        </div>
      ) : (
        <div className={styles.listStack} data-testid={`matches-list-${activeTab}`}>
          {items.map((item) => (
            <SeekerProfileView
              key={item.profile.profileId}
              profile={item.profile}
              hideInlineDetails={true}
              showProfileTypeBadge={true}
              onNameClick={(clickedProfile) => setModalProfileId(clickedProfile.profileId)}
              actions={renderSectionActions(item)}
            />
          ))}
        </div>
      )}

      {/* Shared Profile View Modal (consistent across all 6 sections) */}
      <ProfileViewModal
        profile={modalItem?.profile ?? null}
        onClose={() => setModalProfileId(null)}
        showStatusBadge={true}
        showLinkageBadge={!modalItem?.isPrivateProfile}
        actions={modalItem ? renderSectionActions(modalItem) : undefined}
        expandedFooter={
          modalItem?.alliance ? (
            <AllianceActivityPanel
              alliance={modalItem.alliance}
              apiBasePath={apiBasePath}
              commentCsrfToken={commentCsrfToken}
              onCommentsUpdated={handleCommentsUpdated}
            />
          ) : undefined
        }
      />
    </div>
  );
}

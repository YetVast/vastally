"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Check,
  Eye,
  EyeOff,
  Filter,
  Heart,
  Loader2,
  Pencil,
  PhoneCall,
  Plus,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useNotification } from "@/components/ui/NotificationToast";
import {
  describeBirthFilter,
  getMaxSelectableBirthYearMonth,
  parseBirthYearMonth,
} from "@/lib/seeker/match-filters";
import type {
  AllianceActionType,
  AllianceTimelineEntry,
  BirthYearMonthFilter,
  CandidateProfileCardDto,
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

const MATCH_TABS: Array<{
  id: Extract<MatchSectionTab, "open" | "received" | "sent">;
  label: string;
}> = [
  { id: "open", label: "Open" },
  { id: "received", label: "Received" },
  { id: "sent", label: "Sent" },
];

const EMPTY_COUNTS: MatchTabCountsDto = {
  open: 0,
  received: 0,
  contacted: 0,
  sent: 0,
  saved: 0,
  hidden: 0,
};

type PendingConfirmRequest =
  | {
      kind: "alliance";
      action: AllianceActionType;
      profile: CandidateProfileCardDto;
      title: string;
      message: string;
      confirmLabel: string;
      variant: "primary" | "danger";
    }
  | {
      kind: "remove_saved_private";
      profile: CandidateProfileCardDto;
      title: string;
      message: string;
      confirmLabel: string;
      variant: "danger";
    };

function buildConfirmDescriptor(
  action: AllianceActionType,
  profile: CandidateProfileCardDto
): PendingConfirmRequest {
  const name = profile.fullName;
  switch (action) {
    case "HIDE":
      return {
        kind: "alliance",
        action,
        profile,
        title: "Hide Profile?",
        message:
          "This profile will be removed from your Open Profiles and moved to Hidden Profiles. You can restore it later.",
        confirmLabel: "Hide Profile",
        variant: "danger",
      };
    case "UNHIDE":
      return {
        kind: "alliance",
        action,
        profile,
        title: "Unhide Profile?",
        message: `Restore ${name} from Hidden Profiles? The profile will reappear in Open Profiles if it still satisfies matching eligibility.`,
        confirmLabel: "Unhide Profile",
        variant: "primary",
      };
    case "SAVE":
      return {
        kind: "alliance",
        action,
        profile,
        title: "Save Profile?",
        message: `Add ${name} to your private Saved Profiles list? Only you can see your saved list.`,
        confirmLabel: "Save Profile",
        variant: "primary",
      };
    case "UNSAVE":
      return {
        kind: "alliance",
        action,
        profile,
        title: "Remove from Saved?",
        message: `Remove ${name} from your Saved Profiles list? You can save this profile again later.`,
        confirmLabel: "Remove from Saved",
        variant: "danger",
      };
    case "SEND_INTEREST":
      return {
        kind: "alliance",
        action,
        profile,
        title: "Send Interest?",
        message: `Send an interest request to ${name}? Their account will be able to review and respond to your interest.`,
        confirmLabel: "Send Interest",
        variant: "primary",
      };
    case "ACCEPT_INTEREST":
      return {
        kind: "alliance",
        action,
        profile,
        title: "Accept Interest?",
        message: `Accept the interest from ${name}? Authorized contact details will become enabled for both participants.`,
        confirmLabel: "Accept Interest",
        variant: "primary",
      };
    case "CANCEL_INTEREST":
      return {
        kind: "alliance",
        action,
        profile,
        title: "Cancel Interest?",
        message: `Cancel your pending interest sent to ${name}?`,
        confirmLabel: "Cancel Interest",
        variant: "danger",
      };
    case "CONTACT":
      return {
        kind: "alliance",
        action,
        profile,
        title: "Contact Profile?",
        message: `Record contact with ${name} and unlock their authorized contact details inside this Profile View?`,
        confirmLabel: "Contact",
        variant: "primary",
      };
  }
}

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
  const { notify } = useNotification();
  const resolvedEditPrefix =
    editBioDataPrefix ?? matchesBasePath.replace(/\/matches$/, "/editBioData");

  const maxAllowedBirthYm = useMemo(() => getMaxSelectableBirthYearMonth(), []);

  const [activeTab, setActiveTab] = useState<MatchSectionTab>(initialData.tab);
  const [primaryProfile, setPrimaryProfile] = useState<CandidateProfileCardDto | null>(
    initialData.primaryProfile
  );
  const [appliedFilter, setAppliedFilter] = useState<BirthYearMonthFilter>(
    initialData.appliedFilter.mode === "range"
      ? initialData.appliedFilter
      : { mode: "all" }
  );
  const [quickFilterActive, setQuickFilterActive] = useState(false);
  const [items, setItems] = useState<MatchListItemDto[]>(initialData.items);
  const [counts, setCounts] = useState<MatchTabCountsDto>({
    ...EMPTY_COUNTS,
    ...initialData.counts,
  });
  const [ownProfilesCount, setOwnProfilesCount] = useState<number>(
    initialData.allOwnProfilesCount
  );

  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  const filterAnchorRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);

  // Snapshot keeps Profile View modal open with live updated state even if an action
  // (e.g. Hide, Unhide, Remove from Saved) removes the item from the background list!
  const [modalItemSnapshot, setModalItemSnapshot] = useState<MatchListItemDto | null>(null);
  const [openModalWithContactExpanded, setOpenModalWithContactExpanded] = useState(false);

  // Global confirmation modal state (always layered ABOVE Profile View modal)
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState("");

  // Saved Profile Edit popup modal (two choices: Edit Profile / Delete Profile)
  const [editPopupItem, setEditPopupItem] = useState<MatchListItemDto | null>(null);

  // Filter draft controls: Custom Range checkbox + From / To month pickers (default Show All)
  const [customRangeEnabled, setCustomRangeEnabled] = useState<boolean>(
    initialData.appliedFilter.mode === "range"
  );
  const [rangeStartYm, setRangeStartYm] = useState<string>(
    initialData.appliedFilter.startYearMonth ?? ""
  );
  const [rangeEndYm, setRangeEndYm] = useState<string>(
    initialData.appliedFilter.endYearMonth ?? ""
  );
  const [filterError, setFilterError] = useState<string>(initialData.filterError || "");
  const isCustomRangeActive = appliedFilter.mode === "range" && !quickFilterActive;

  // Dynamic birth-date quick filter derived strictly from active primary profile DOB
  const primaryBirthYm = useMemo(
    () =>
      primaryProfile && primaryProfile.status !== "IGNORED"
        ? parseBirthYearMonth(primaryProfile.dateOfBirth)
        : null,
    [primaryProfile]
  );
  const quickFilterConfig = useMemo(() => {
    if (!primaryProfile || primaryProfile.status === "IGNORED" || !primaryBirthYm) {
      return null;
    }
    if (primaryProfile.profileType === "GROOM") {
      return {
        label: "Born After My DOB",
        filter: {
          mode: "range" as const,
          startYearMonth: primaryBirthYm.isoKey,
          endYearMonth: maxAllowedBirthYm,
        },
      };
    }
    return {
      label: "Born Before My DOB",
      filter: {
        mode: "range" as const,
        startYearMonth: "1947-08",
        endYearMonth: primaryBirthYm.isoKey,
      },
    };
  }, [primaryProfile, primaryBirthYm, maxAllowedBirthYm]);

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

  const buildFilterQuery = useCallback(
    (tab: MatchSectionTab, filter: BirthYearMonthFilter) => {
      const sp = new URLSearchParams();
      sp.set("tab", tab);
      if (filter.mode === "range") {
        sp.set("filterMode", "range");
        if (filter.startYearMonth) sp.set("start", filter.startYearMonth);
        if (filter.endYearMonth) sp.set("end", filter.endYearMonth);
      } else {
        sp.set("filterMode", "all");
      }
      return sp.toString();
    },
    []
  );

  const fetchMatches = useCallback(
    async (tab: MatchSectionTab, filter: BirthYearMonthFilter): Promise<boolean> => {
      setLoading(true);
      try {
        const qs = buildFilterQuery(tab, filter);
        const res = await fetch(`${apiBasePath}/matches?${qs}`, { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as Partial<MatchesResponseDto> & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data?.error || "Unable to load matches.");
        }

        setActiveTab(data.tab || tab);
        setPrimaryProfile(data.primaryProfile ?? null);
        setAppliedFilter(
          data.appliedFilter?.mode === "range" ? data.appliedFilter : { mode: "all" }
        );
        setItems(data.items ?? []);
        setCounts({ ...EMPTY_COUNTS, ...(data.counts ?? {}) });
        setOwnProfilesCount(data.allOwnProfilesCount ?? 0);
        setFilterError(data.filterError || "");
        return !data.filterError;
      } catch (err) {
        notify({
          type: "error",
          message: (err as Error).message || "Unable to load matches.",
        });
        return false;
      } finally {
        setLoading(false);
      }
    },
    [apiBasePath, buildFilterQuery, notify]
  );

  // Sync tab & data when SSR props change (e.g. clicking Navbar options)
  useEffect(() => {
    setActiveTab(initialData.tab);
    setPrimaryProfile(initialData.primaryProfile);
    setAppliedFilter(
      initialData.appliedFilter.mode === "range"
        ? initialData.appliedFilter
        : { mode: "all" }
    );
    setQuickFilterActive(false);
    setItems(initialData.items);
    setCounts({ ...EMPTY_COUNTS, ...initialData.counts });
    setOwnProfilesCount(initialData.allOwnProfilesCount);
    setFilterError(initialData.filterError || "");
    setModalItemSnapshot(null);
    setOpenModalWithContactExpanded(false);
    setCustomRangeEnabled(initialData.appliedFilter.mode === "range");
    setRangeStartYm(initialData.appliedFilter.startYearMonth ?? "");
    setRangeEndYm(initialData.appliedFilter.endYearMonth ?? "");
    notifyNavbarTab(initialData.tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialData.tab, initialData.items, initialData.primaryProfile?.profileId]);

  const handleTabSelect = async (tab: MatchSectionTab) => {
    setModalItemSnapshot(null);
    setOpenModalWithContactExpanded(false);
    setActiveTab(tab);
    notifyNavbarTab(tab);
    await fetchMatches(tab, appliedFilter);
  };

  const handleToggleQuickFilter = async () => {
    if (!quickFilterConfig || loading) return;
    if (quickFilterActive) {
      setQuickFilterActive(false);
      setCustomRangeEnabled(false);
      setRangeStartYm("");
      setRangeEndYm("");
      await fetchMatches(activeTab, { mode: "all" });
      return;
    }
    setFilterError("");
    setQuickFilterActive(true);
    setCustomRangeEnabled(false);
    await fetchMatches(activeTab, quickFilterConfig.filter);
  };

  const handleApplyFilter = async (e: React.FormEvent) => {
    e.preventDefault();
    setFilterError("");

    if (!customRangeEnabled) {
      setQuickFilterActive(false);
      const ok = await fetchMatches(activeTab, { mode: "all" });
      if (ok) {
        setRangeStartYm("");
        setRangeEndYm("");
        setFilterDropdownOpen(false);
      }
      return;
    }

    if (!/^\d{4}-\d{2}$/.test(rangeStartYm) || !/^\d{4}-\d{2}$/.test(rangeEndYm)) {
      setFilterError("Please select both a From and To birth year/month.");
      return;
    }
    if (rangeStartYm > rangeEndYm) {
      setFilterError("From year/month must be earlier than or equal to To year/month.");
      return;
    }
    if (rangeStartYm > maxAllowedBirthYm || rangeEndYm > maxAllowedBirthYm) {
      setFilterError(
        `Birth year/month cannot be later than ${maxAllowedBirthYm} (minimum age 18).`
      );
      return;
    }

    setQuickFilterActive(false);
    const next: BirthYearMonthFilter = {
      mode: "range",
      startYearMonth: rangeStartYm,
      endYearMonth: rangeEndYm,
    };
    const ok = await fetchMatches(activeTab, next);
    if (ok) setFilterDropdownOpen(false);
  };

  const handleShowAllFilter = async () => {
    setFilterError("");
    setQuickFilterActive(false);
    setCustomRangeEnabled(false);
    setRangeStartYm("");
    setRangeEndYm("");
    const ok = await fetchMatches(activeTab, { mode: "all" });
    if (ok) setFilterDropdownOpen(false);
  };

  const openProfileViewForItem = (item: MatchListItemDto, expandContact = false) => {
    setOpenModalWithContactExpanded(expandContact);
    setModalItemSnapshot(item);
  };

  /**
   * Required Contact / Save / Hide / Interest interaction flow:
   *  1. Open shared Profile View modal FIRST.
   *  2. Show confirmation modal ABOVE Profile View modal.
   *  3. On confirmation, execute operation in background without closing Profile View or redirecting.
   *  4. Update action state & emit top-center notification toast.
   */
  const requestAllianceAction = (
    action: AllianceActionType,
    item: MatchListItemDto
  ) => {
    const isPrivateItem = Boolean(item.isPrivateProfile || item.profile.isPrivateProfile);
    if ((!primaryProfile && !isPrivateItem) || confirmBusy) return;
    // Always open Profile View modal first before showing confirmation!
    setModalItemSnapshot((prev) =>
      prev?.profile.profileId === item.profile.profileId ? prev : item
    );
    if (action === "CONTACT") {
      setOpenModalWithContactExpanded(true);
    }
    setConfirmError("");
    const baseDesc = buildConfirmDescriptor(action, item.profile);
    if (isPrivateItem && action === "HIDE") {
      setPendingConfirm({
        ...baseDesc,
        message:
          "This private profile will be moved from your Saved Profiles to Hidden Profiles. Its PRIVATE status, ownership, and data remain untouched.",
      });
      return;
    }
    if (isPrivateItem && action === "UNHIDE") {
      setPendingConfirm({
        ...baseDesc,
        message: `Restore "${item.profile.fullName}" from Hidden Profiles back to your Saved Profiles?`,
      });
      return;
    }
    setPendingConfirm(baseDesc);
  };

  const openSavedEditPopup = (item: MatchListItemDto) => {
    if (confirmBusy) return;
    setModalItemSnapshot((prev) =>
      prev?.profile.profileId === item.profile.profileId ? prev : item
    );
    setEditPopupItem(item);
  };

  const requestDeleteSavedProfile = (item: MatchListItemDto) => {
    if (confirmBusy) return;
    setEditPopupItem(null);
    setModalItemSnapshot(item);
    setConfirmError("");
    setPendingConfirm({
      kind: "remove_saved_private",
      profile: item.profile,
      title: "Delete Saved Profile?",
      message: `Remove "${item.profile.fullName}" from your Saved Profiles list? This only removes your saved record and will NOT delete the original candidate profile, biodata, photos, or documents.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
  };

  const executePendingConfirm = async () => {
    if (!pendingConfirm || confirmBusy) return;
    setConfirmBusy(true);
    setConfirmError("");

    try {
      if (pendingConfirm.kind === "remove_saved_private") {
        const res = await fetch(`${apiBasePath}/alliances/action`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-csrf-token": actionCsrfToken,
          },
          body: JSON.stringify({
            action: "UNSAVE",
            actorProfileId: pendingConfirm.profile.profileId,
            targetProfileId: pendingConfirm.profile.profileId,
            csrfToken: actionCsrfToken,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Unable to remove saved profile.");
        }
        const removedName = pendingConfirm.profile.fullName;
        setPendingConfirm(null);
        setModalItemSnapshot(null);
        notify({
          type: "success",
          message: `"${removedName}" removed from Saved Profiles.`,
        });
        await fetchMatches(activeTab, appliedFilter);
        return;
      }

      const isPrivateTarget = Boolean(pendingConfirm.profile.isPrivateProfile);
      if (!primaryProfile && !isPrivateTarget) {
        throw new Error("No active primary profile found.");
      }

      const { action, profile: targetProfile } = pendingConfirm;
      const res = await fetch(`${apiBasePath}/alliances/action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": actionCsrfToken,
        },
        body: JSON.stringify({
          action,
          actorProfileId: primaryProfile?.profileId || targetProfile.profileId,
          targetProfileId: targetProfile.profileId,
          csrfToken: actionCsrfToken,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Unable to complete action.");
      }

      // Keep user in the EXACT same Profile View modal and update its snapshot in-place!
      if (data.targetProfile && data.alliance) {
        setModalItemSnapshot((prev) => ({
          profile: data.targetProfile as CandidateProfileCardDto,
          alliance: data.alliance as MatchListItemDto["alliance"],
          ...(prev?.isPrivateProfile || (data.targetProfile as CandidateProfileCardDto).isPrivateProfile
            ? { isPrivateProfile: true }
            : {}),
        }));
      }

      const actionFeedback: Record<AllianceActionType, string> = {
        SEND_INTEREST: `Interest sent to ${targetProfile.fullName}.`,
        ACCEPT_INTEREST: `Interest accepted for ${targetProfile.fullName}. Contact details are now enabled.`,
        CANCEL_INTEREST: `Pending interest cancelled for ${targetProfile.fullName}.`,
        SAVE: `${targetProfile.fullName} saved privately to Saved Profiles.`,
        UNSAVE: `${targetProfile.fullName} removed from Saved Profiles.`,
        HIDE: `${targetProfile.fullName} moved to Hidden Profiles.`,
        UNHIDE: `${targetProfile.fullName} restored from Hidden Profiles.`,
        CONTACT: `Contact recorded for ${targetProfile.fullName}. Authorized contact details are unlocked.`,
      };

      setPendingConfirm(null);
      notify({ type: "success", message: actionFeedback[action] });

      // Refresh background list without switching tabs or closing Profile View!
      await fetchMatches(activeTab, appliedFilter);
    } catch (err) {
      const msg = (err as Error).message || "Unable to complete action.";
      setConfirmError(msg);
      notify({ type: "error", message: msg });
    } finally {
      setConfirmBusy(false);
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
    setModalItemSnapshot((prev) =>
      prev?.alliance?.allianceId === allianceId
        ? {
            ...prev,
            alliance: {
              ...prev.alliance,
              myPrivateEntries: nextPrivateEntries,
            },
          }
        : prev
    );
  };

  const isMatchesTabSection =
    activeTab === "open" || activeTab === "received" || activeTab === "sent";

  const activeFilterLabel = quickFilterActive && quickFilterConfig
    ? `${quickFilterConfig.label} (${primaryBirthYm?.display})`
    : describeBirthFilter(appliedFilter);

  /**
   * Renders contextual actions WITHOUT ever showing "No contact info available"
   * on cards or in the Profile View options row!
   */
  const renderCardActions = (item: MatchListItemDto) => {
    const { profile, alliance } = item;
    const isPrivate = Boolean(item.isPrivateProfile || profile.isPrivateProfile);
    const isLinked = Boolean(profile.hasLinkedAccount);
    const isSaved = Boolean(alliance?.mySaved);
    const isHidden = Boolean(alliance?.myHidden);
    const interestState = alliance?.interestState ?? "NONE";
    const contactEnabled = Boolean(alliance?.contactEnabled || interestState === "ACCEPTED");
    const isContacted = Boolean(alliance?.contacted);

    if (isPrivate) {
      return (
        <>
          <button
            type="button"
            className={styles.actionBtnPrimary}
            disabled={confirmBusy}
            onClick={() => openSavedEditPopup(item)}
            data-testid="saved-edit-btn"
          >
            <Pencil size={14} aria-hidden="true" />
            Edit
          </button>
          {isHidden || activeTab === "hidden" ? (
            <button
              type="button"
              className={styles.actionBtnSecondary}
              disabled={confirmBusy}
              onClick={() => requestAllianceAction("UNHIDE", item)}
              data-testid="unhide-profile-btn"
            >
              <Eye size={14} aria-hidden="true" />
              Unhide
            </button>
          ) : (
            <button
              type="button"
              className={styles.actionBtnDanger}
              disabled={confirmBusy}
              onClick={() => requestAllianceAction("HIDE", item)}
              data-testid="private-hide-btn"
            >
              <EyeOff size={14} aria-hidden="true" />
              Hide
            </button>
          )}
        </>
      );
    }

    if (isHidden || activeTab === "hidden") {
      return (
        <>
          <button
            type="button"
            className={styles.actionBtnPrimary}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction("UNHIDE", item)}
            data-testid="unhide-profile-btn"
          >
            <Eye size={14} aria-hidden="true" />
            Unhide
          </button>
          {isContacted ? (
            <span className={styles.contactedStatusBadge} data-testid="contacted-status-badge">
              <PhoneCall size={14} aria-hidden="true" />
              Contacted
            </span>
          ) : (isLinked && contactEnabled) || (!isLinked && profile.hasAvailableContactInfo) ? (
            <button
              type="button"
              className={styles.actionBtnSecondary}
              disabled={confirmBusy}
              onClick={() => requestAllianceAction("CONTACT", item)}
            >
              <PhoneCall size={14} aria-hidden="true" />
              Contact
            </button>
          ) : null}
        </>
      );
    }

    if (activeTab === "received") {
      return (
        <>
          {interestState === "ACCEPTED" ? (
            <span className={styles.acceptedHintBadge}>
              <Check size={13} aria-hidden="true" />
              Accepted
            </span>
          ) : (
            <button
              type="button"
              className={styles.actionBtnSuccess}
              disabled={confirmBusy}
              onClick={() => requestAllianceAction("ACCEPT_INTEREST", item)}
            >
              <Check size={14} aria-hidden="true" />
              Accept Interest
            </button>
          )}
          {interestState === "ACCEPTED" && !isContacted && (
            <button
              type="button"
              className={styles.actionBtnPrimary}
              disabled={confirmBusy}
              onClick={() => requestAllianceAction("CONTACT", item)}
            >
              <PhoneCall size={14} aria-hidden="true" />
              Contact
            </button>
          )}
          <button
            type="button"
            className={styles.actionBtnSecondary}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction(isSaved ? "UNSAVE" : "SAVE", item)}
          >
            {isSaved ? (
              <>
                <BookmarkCheck size={14} aria-hidden="true" />
                Remove from Saved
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
            disabled={confirmBusy}
            onClick={() => requestAllianceAction("HIDE", item)}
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
              disabled={confirmBusy}
              onClick={() => requestAllianceAction("CANCEL_INTEREST", item)}
            >
              <XCircle size={14} aria-hidden="true" />
              Cancel Interest
            </button>
          )}
          <button
            type="button"
            className={styles.actionBtnSecondary}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction(isSaved ? "UNSAVE" : "SAVE", item)}
          >
            {isSaved ? (
              <>
                <BookmarkCheck size={14} aria-hidden="true" />
                Remove from Saved
              </>
            ) : (
              <>
                <Bookmark size={14} aria-hidden="true" />
                Save
              </>
            )}
          </button>
          {isContacted ? (
            <span className={styles.contactedStatusBadge} data-testid="contacted-status-badge">
              <PhoneCall size={14} aria-hidden="true" />
              Contacted
            </span>
          ) : contactEnabled ? (
            <button
              type="button"
              className={styles.actionBtnPrimary}
              disabled={confirmBusy}
              onClick={() => requestAllianceAction("CONTACT", item)}
            >
              <PhoneCall size={14} aria-hidden="true" />
              Contact
            </button>
          ) : null}
        </>
      );
    }

    // Open & Saved cards
    return (
      <>
        {isLinked ? (
          interestState === "NONE" || interestState === "CANCELLED" ? (
            <button
              type="button"
              className={styles.actionBtnPrimary}
              disabled={confirmBusy}
              onClick={() => requestAllianceAction("SEND_INTEREST", item)}
            >
              <Heart size={14} aria-hidden="true" />
              Send Interest
            </button>
          ) : null
        ) : isContacted ? (
          <span className={styles.contactedStatusBadge} data-testid="contacted-status-badge">
            <PhoneCall size={14} aria-hidden="true" />
            Contacted
          </span>
        ) : profile.hasAvailableContactInfo ? (
          <button
            type="button"
            className={styles.actionBtnPrimary}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction("CONTACT", item)}
          >
            <PhoneCall size={14} aria-hidden="true" />
            Contact
          </button>
        ) : null}
        <button
          type="button"
          className={styles.actionBtnSecondary}
          disabled={confirmBusy}
          onClick={() => requestAllianceAction(isSaved ? "UNSAVE" : "SAVE", item)}
        >
          {isSaved ? (
            <>
              <BookmarkCheck size={14} aria-hidden="true" />
              Remove from Saved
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
          disabled={confirmBusy}
          onClick={() => requestAllianceAction("HIDE", item)}
        >
          <EyeOff size={14} aria-hidden="true" />
          Hide
        </button>
      </>
    );
  };

  /**
   * Modal Options Row actions (placed BETWEEN "Contact Details (N)" and rightmost "Notes").
   * Never duplicates Contact Details button!
   */
  const renderModalOptionsActions = (item: MatchListItemDto) => {
    const { profile, alliance } = item;
    const isPrivate = Boolean(item.isPrivateProfile || profile.isPrivateProfile);
    const isLinked = Boolean(profile.hasLinkedAccount);
    const isSaved = Boolean(alliance?.mySaved);
    const isHidden = Boolean(alliance?.myHidden);
    const interestState = alliance?.interestState ?? "NONE";

    if (isPrivate) {
      return (
        <>
          <button
            type="button"
            className={styles.actionBtnPrimary}
            disabled={confirmBusy}
            onClick={() => openSavedEditPopup(item)}
            data-testid="saved-edit-btn"
          >
            <Pencil size={14} aria-hidden="true" />
            Edit
          </button>
          {isHidden || activeTab === "hidden" ? (
            <button
              type="button"
              className={styles.actionBtnSecondary}
              disabled={confirmBusy}
              onClick={() => requestAllianceAction("UNHIDE", item)}
              data-testid="unhide-profile-btn"
            >
              <Eye size={14} aria-hidden="true" />
              Unhide
            </button>
          ) : (
            <button
              type="button"
              className={styles.actionBtnDanger}
              disabled={confirmBusy}
              onClick={() => requestAllianceAction("HIDE", item)}
              data-testid="private-hide-btn"
            >
              <EyeOff size={14} aria-hidden="true" />
              Hide
            </button>
          )}
        </>
      );
    }

    return (
      <>
        {isLinked && !isHidden && (interestState === "NONE" || interestState === "CANCELLED") && (
          <button
            type="button"
            className={styles.actionBtnPrimary}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction("SEND_INTEREST", item)}
          >
            <Heart size={14} aria-hidden="true" />
            Send Interest
          </button>
        )}
        {isLinked && !isHidden && activeTab === "received" && interestState === "SENT" && (
          <button
            type="button"
            className={styles.actionBtnSuccess}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction("ACCEPT_INTEREST", item)}
          >
            <Check size={14} aria-hidden="true" />
            Accept Interest
          </button>
        )}
        {isLinked && !isHidden && interestState === "SENT" && alliance?.role === "sender" && (
          <button
            type="button"
            className={styles.actionBtnDanger}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction("CANCEL_INTEREST", item)}
          >
            <XCircle size={14} aria-hidden="true" />
            Cancel Interest
          </button>
        )}
        <button
          type="button"
          className={styles.actionBtnSecondary}
          disabled={confirmBusy}
          onClick={() => requestAllianceAction(isSaved ? "UNSAVE" : "SAVE", item)}
        >
          {isSaved ? (
            <>
              <BookmarkCheck size={14} aria-hidden="true" />
              Remove from Saved
            </>
          ) : (
            <>
              <Bookmark size={14} aria-hidden="true" />
              Save
            </>
          )}
        </button>
        {isHidden ? (
          <button
            type="button"
            className={styles.actionBtnPrimary}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction("UNHIDE", item)}
            data-testid="unhide-profile-btn"
          >
            <Eye size={14} aria-hidden="true" />
            Unhide
          </button>
        ) : (
          <button
            type="button"
            className={styles.actionBtnDanger}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction("HIDE", item)}
          >
            <EyeOff size={14} aria-hidden="true" />
            Hide
          </button>
        )}
      </>
    );
  };

  const canTriggerContactConfirm = (item: MatchListItemDto): boolean => {
    const { profile, alliance } = item;
    if (item.isPrivateProfile || profile.isPrivateProfile) return false;
    if (alliance?.contacted) return false;
    const isLinked = Boolean(profile.hasLinkedAccount);
    const contactEnabled = Boolean(
      alliance?.contactEnabled || alliance?.interestState === "ACCEPTED"
    );
    return isLinked ? contactEnabled : Boolean(profile.hasAvailableContactInfo);
  };

  const renderModalContactAction = (item: MatchListItemDto) => {
    if (!canTriggerContactConfirm(item)) return undefined;
    return (
      <button
        type="button"
        className={styles.actionBtnPrimary}
        disabled={confirmBusy}
        onClick={() => requestAllianceAction("CONTACT", item)}
      >
        <PhoneCall size={14} aria-hidden="true" />
        Contact
      </button>
    );
  };

  const privateProfileHref = `${addProfileHref}${addProfileHref.includes("?") ? "&" : "?"}mode=private`;

  const showListingToolbar = activeTab !== "hidden" && activeTab !== "contacted";

  return (
    <div className={styles.container} aria-label={`Matches in ${unitDisplayName}`}>
      {(isMatchesTabSection || showListingToolbar) && (
        <div className={styles.stickyControlsBar} data-testid="matches-sticky-controls">
          {isMatchesTabSection && (
            /* Permanently displayed 3-tab Matches row: Open | Received | Sent (NEVER a dropdown) */
            <nav
              className={styles.tabBarAlwaysVisible}
              aria-label="Matches sections"
              data-testid="matches-tabs-row"
            >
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
                    <span>{t.label}</span>
                    <span className={styles.tabCount}>{counts[t.id]}</span>
                  </button>
                );
              })}
            </nav>
          )}

          {/* Listing toolbar: omitted on Contacted (title-only list) and Hidden */}
          {showListingToolbar && (
            <div className={styles.listingToolbar}>
          <div className={styles.filterDropdownAnchor} ref={filterAnchorRef}>
            <button
              type="button"
              className={`${styles.filterToggleButton} ${
                isCustomRangeActive ? styles.filterToggleButtonActive : ""
              }`}
              aria-expanded={filterDropdownOpen}
              aria-controls="matches-filter-popover"
              data-testid="matches-filter-btn"
              data-filter-active={isCustomRangeActive ? "true" : "false"}
              onClick={() => setFilterDropdownOpen((prev) => !prev)}
            >
              <Filter size={15} aria-hidden="true" />
              <span>Filter</span>
              {isCustomRangeActive && (
                <span className={styles.activeFilterDot} aria-hidden="true" />
              )}
            </button>

            {/* Dynamic DOB quick filter on Open tab ONLY (hidden when no eligible primary exists) */}
            {activeTab === "open" && quickFilterConfig && (
              <button
                type="button"
                className={`${styles.quickFilterButton} ${
                  quickFilterActive ? styles.filterToggleButtonActive : ""
                }`}
                aria-pressed={quickFilterActive}
                onClick={handleToggleQuickFilter}
                disabled={loading}
                data-testid="dob-quick-filter-btn"
              >
                {quickFilterConfig.label}
              </button>
            )}

            <span className={styles.activeFilterSummary} data-testid="active-filter-summary">
              {activeFilterLabel}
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

                <label className={styles.checkboxRow} htmlFor="match-custom-range-toggle">
                  <input
                    id="match-custom-range-toggle"
                    type="checkbox"
                    checked={customRangeEnabled}
                    onChange={(e) => {
                      setCustomRangeEnabled(e.target.checked);
                      setFilterError("");
                    }}
                    data-testid="custom-range-checkbox"
                  />
                  <span>Custom Range</span>
                </label>

                {customRangeEnabled && (
                  <div className={styles.filterRowPair} data-testid="custom-range-pickers">
                    <div className={styles.filterField}>
                      <label className={styles.filterLabel} htmlFor="match-range-start">
                        From (inclusive)
                      </label>
                      <input
                        id="match-range-start"
                        type="month"
                        max={maxAllowedBirthYm}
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
                        max={maxAllowedBirthYm}
                        className={styles.filterInput}
                        value={rangeEndYm}
                        onChange={(e) => setRangeEndYm(e.target.value)}
                      />
                    </div>
                  </div>
                )}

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
                    onClick={handleShowAllFilter}
                    data-testid="filter-show-all-btn"
                  >
                    Show All
                  </button>
                  <button
                    type="submit"
                    className={styles.filterBtnPrimary}
                    disabled={loading}
                    data-testid="filter-apply-btn"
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
        </div>
      )}

      {/* Content Area */}
      {loading ? (
        <div className={styles.loadingCard} role="status">
          <Loader2 size={24} color="var(--primary)" aria-hidden="true" />
          <span>Loading profiles...</span>
        </div>
      ) : activeTab !== "saved" && activeTab !== "hidden" && ownProfilesCount === 0 ? (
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
      ) : activeTab !== "saved" && activeTab !== "hidden" && !primaryProfile ? (
        <div className={styles.emptyCard}>
          <AlertCircle size={32} color="var(--primary)" aria-hidden="true" />
          <h2 className={styles.emptyTitle}>No active primary profile</h2>
          <p style={{ margin: 0, maxWidth: "480px" }}>
            You have {ownProfilesCount} registered{" "}
            {ownProfilesCount === 1 ? "profile" : "profiles"}, but{" "}
            {ownProfilesCount === 1 ? "it is" : "none are"} currently eligible to be set
            as Primary. Reactivate a profile in My Profile or add a new active profile.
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
          <h2 className={styles.emptyTitle}>No profiles found</h2>
          <p style={{ margin: 0, maxWidth: "460px" }}>
            {activeTab === "saved"
              ? "Save profiles from Open or click Add Private Profile to keep personal candidate notes visible only to you."
              : activeTab === "hidden"
                ? "No hidden profiles. Profiles you hide will appear here and can be restored anytime."
                : activeTab === "contacted"
                  ? "No contacted profiles yet."
                  : "Try adjusting your filter or click Show All to view all eligible profiles."}
          </p>
          {activeTab === "saved" ? (
            <Link href={privateProfileHref} className={styles.primaryLinkBtn}>
              <Plus size={15} aria-hidden="true" />
              Add Private Profile
            </Link>
          ) : null}
        </div>
      ) : activeTab === "contacted" ? (
        /* Contacted tab: strictly identity/title rows only (no photos, biodata, or action buttons) */
        <div className={styles.listStackCompact} data-testid="matches-list-contacted">
          {items.map((item) => (
            <SeekerProfileView
              key={item.profile.profileId}
              profile={item.profile}
              titleOnly={true}
              showProfileTypeBadge={true}
              showStatusBadge={true}
              showLinkageBadge={!item.isPrivateProfile}
              onNameClick={() => openProfileViewForItem(item, false)}
            />
          ))}
        </div>
      ) : (
        <div className={styles.listStack} data-testid={`matches-list-${activeTab}`}>
          {items.map((item) => (
            <SeekerProfileView
              key={item.profile.profileId}
              profile={item.profile}
              hideInlineDetails={true}
              showProfileTypeBadge={true}
              showStatusBadge={true}
              showLinkageBadge={!item.isPrivateProfile}
              onNameClick={() => openProfileViewForItem(item, false)}
              actions={renderCardActions(item)}
            />
          ))}
        </div>
      )}

      {/* Shared Profile View Modal (remains open during background Save/Hide/Contact!) */}
      <ProfileViewModal
        key={
          modalItemSnapshot
            ? `${modalItemSnapshot.profile.profileId}-${openModalWithContactExpanded ? "c1" : "c0"}`
            : "modal-closed"
        }
        profile={modalItemSnapshot?.profile ?? null}
        onClose={() => {
          setModalItemSnapshot(null);
          setOpenModalWithContactExpanded(false);
        }}
        showStatusBadge={true}
        showLinkageBadge={!modalItemSnapshot?.isPrivateProfile}
        defaultContactOpen={openModalWithContactExpanded}
        actions={modalItemSnapshot ? renderModalOptionsActions(modalItemSnapshot) : undefined}
        onContactOptionClick={
          modalItemSnapshot && canTriggerContactConfirm(modalItemSnapshot)
            ? () => requestAllianceAction("CONTACT", modalItemSnapshot)
            : undefined
        }
        contactSectionAction={
          modalItemSnapshot ? renderModalContactAction(modalItemSnapshot) : undefined
        }
        expandedFooter={
          modalItemSnapshot?.alliance ? (
            <AllianceActivityPanel
              alliance={modalItemSnapshot.alliance}
              apiBasePath={apiBasePath}
              commentCsrfToken={commentCsrfToken}
              onCommentsUpdated={handleCommentsUpdated}
            />
          ) : undefined
        }
      />

      {/* Saved Profile Edit Options Modal (Edit Profile / Delete Profile) */}
      {editPopupItem && (
        <div
          className={styles.editPopupBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="saved-edit-popup-title"
          data-testid="saved-edit-popup-modal"
          onClick={() => setEditPopupItem(null)}
        >
          <div
            className={styles.editPopupDialog}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.editPopupHeader}>
              <h2 id="saved-edit-popup-title" className={styles.editPopupTitle}>
                {editPopupItem.profile.fullName}
              </h2>
              <button
                type="button"
                className={styles.editPopupCloseBtn}
                aria-label="Close edit options"
                onClick={() => setEditPopupItem(null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <p className={styles.editPopupSubtitle}>
              Choose an action for this saved profile.
            </p>
            <div className={styles.editPopupActions}>
              <Link
                href={`${resolvedEditPrefix}/${encodeURIComponent(editPopupItem.profile.profileId)}?from=saved`}
                className={styles.actionBtnPrimary}
                data-testid="saved-edit-profile-option"
                onClick={() => setEditPopupItem(null)}
              >
                <Pencil size={14} aria-hidden="true" />
                Edit Profile
              </Link>
              <button
                type="button"
                className={styles.actionBtnDanger}
                disabled={confirmBusy}
                data-testid="saved-delete-profile-option"
                onClick={() => requestDeleteSavedProfile(editPopupItem)}
              >
                <Trash2 size={14} aria-hidden="true" />
                Delete Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Reusable In-App Confirmation Modal (layered ABOVE Profile View modal) */}
      <ConfirmModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || "Confirm Action"}
        message={pendingConfirm?.message || ""}
        confirmLabel={pendingConfirm?.confirmLabel || "Confirm"}
        cancelLabel="Cancel"
        variant={pendingConfirm?.variant || "primary"}
        busy={confirmBusy}
        errorMessage={confirmError}
        onConfirm={executePendingConfirm}
        onCancel={() => {
          if (!confirmBusy) {
            setPendingConfirm(null);
            setConfirmError("");
          }
        }}
        testId="matches-action-confirm-modal"
      />
    </div>
  );
}

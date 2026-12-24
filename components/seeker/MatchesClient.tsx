"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Filter,
  Heart,
  Info,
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
import {
  describeBirthFilter,
  getMaxSelectableBirthYearMonth,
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

/**
 * Matches page tabs — ALWAYS permanently displayed side-by-side (never a dropdown):
 * 1. Open
 * 2. Received
 * 3. Sent
 */
const MATCH_TABS: Array<{
  id: Extract<MatchSectionTab, "open" | "received" | "sent">;
  label: string;
}> = [
  { id: "open", label: "Open" },
  { id: "received", label: "Received" },
  { id: "sent", label: "Sent" },
];

const SECTION_META: Record<MatchSectionTab, { title: string; subtitle: string }> = {
  open: {
    title: "Open",
    subtitle: "Eligible matches based on your active primary profile.",
  },
  received: {
    title: "Received",
    subtitle: "Interests received from verified Seeker accounts.",
  },
  sent: {
    title: "Sent",
    subtitle: "Interests you have sent to verified Seeker accounts.",
  },
  contacted: {
    title: "Contacted",
    subtitle:
      "Profiles you have contacted through accepted interests or available contact details.",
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

type PendingConfirmRequest =
  | {
      kind: "alliance";
      action: AllianceActionType;
      profile: CandidateProfileCardDto;
      title: string;
      message: string;
      confirmLabel: string;
      variant: "primary" | "danger";
      openModalAfterContact?: boolean;
    }
  | {
      kind: "delete_private";
      profile: CandidateProfileCardDto;
      title: string;
      message: string;
      confirmLabel: string;
      variant: "danger";
    };

function buildConfirmDescriptor(
  action: AllianceActionType,
  profile: CandidateProfileCardDto,
  openModalAfterContact?: boolean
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
        message: `Record contact with ${name} and unlock their authorized contact details in your Contacted list?`,
        confirmLabel: "Contact",
        variant: "primary",
        openModalAfterContact,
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
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  // Shared Profile View modal state
  const [modalProfileId, setModalProfileId] = useState<string | null>(null);
  const [openModalWithContactExpanded, setOpenModalWithContactExpanded] = useState(false);

  // Reusable global confirmation modal state
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState("");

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
  const isCustomRangeActive = appliedFilter.mode === "range";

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
        setErrorMessage((err as Error).message || "Unable to load matches.");
        return false;
      } finally {
        setLoading(false);
      }
    },
    [apiBasePath, buildFilterQuery]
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
    setItems(initialData.items);
    setCounts({ ...EMPTY_COUNTS, ...initialData.counts });
    setOwnProfilesCount(initialData.allOwnProfilesCount);
    setFilterError(initialData.filterError || "");
    setModalProfileId(null);
    setOpenModalWithContactExpanded(false);
    setCustomRangeEnabled(initialData.appliedFilter.mode === "range");
    setRangeStartYm(initialData.appliedFilter.startYearMonth ?? "");
    setRangeEndYm(initialData.appliedFilter.endYearMonth ?? "");
    notifyNavbarTab(initialData.tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialData.tab, initialData.items, initialData.primaryProfile?.profileId]);

  const handleTabSelect = async (tab: MatchSectionTab) => {
    setStatusMessage("");
    setModalProfileId(null);
    setOpenModalWithContactExpanded(false);
    setActiveTab(tab);
    notifyNavbarTab(tab);
    await fetchMatches(tab, appliedFilter);
  };

  const handleApplyFilter = async (e: React.FormEvent) => {
    e.preventDefault();
    setFilterError("");
    setStatusMessage("");

    if (!customRangeEnabled) {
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
    setCustomRangeEnabled(false);
    setRangeStartYm("");
    setRangeEndYm("");
    const ok = await fetchMatches(activeTab, { mode: "all" });
    if (ok) setFilterDropdownOpen(false);
  };

  const requestAllianceAction = (
    action: AllianceActionType,
    targetProfile: CandidateProfileCardDto,
    options?: { openModalAfterContact?: boolean }
  ) => {
    if (!primaryProfile || confirmBusy) return;
    setConfirmError("");
    setPendingConfirm(
      buildConfirmDescriptor(action, targetProfile, options?.openModalAfterContact)
    );
  };

  const requestDeletePrivateProfile = (profile: CandidateProfileCardDto) => {
    if (confirmBusy || !profileStatusCsrfToken) return;
    setConfirmError("");
    setPendingConfirm({
      kind: "delete_private",
      profile,
      title: "Delete Private Profile?",
      message: `Permanently delete your private profile "${profile.fullName}"? This action cannot be undone.`,
      confirmLabel: "Confirm Delete",
      variant: "danger",
    });
  };

  const executePendingConfirm = async () => {
    if (!pendingConfirm || confirmBusy) return;
    setConfirmBusy(true);
    setConfirmError("");
    setErrorMessage("");
    setStatusMessage("");

    try {
      if (pendingConfirm.kind === "delete_private") {
        const res = await fetch(
          `${apiBasePath}/seekers/${encodeURIComponent(pendingConfirm.profile.profileId)}`,
          {
            method: "DELETE",
            headers: {
              "x-csrf-token": profileStatusCsrfToken || "",
            },
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Unable to delete private profile.");
        }
        const deletedName = pendingConfirm.profile.fullName;
        setPendingConfirm(null);
        setModalProfileId(null);
        setStatusMessage(`Private profile "${deletedName}" deleted.`);
        await fetchMatches(activeTab, appliedFilter);
        return;
      }

      if (!primaryProfile) {
        throw new Error("No active primary profile found.");
      }

      const { action, profile: targetProfile, openModalAfterContact } = pendingConfirm;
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

      setPendingConfirm(null);
      setStatusMessage(actionFeedback[action]);

      if (action === "HIDE" || action === "UNHIDE") {
        setModalProfileId(null);
      }

      await fetchMatches(activeTab, appliedFilter);

      if (action === "CONTACT" && openModalAfterContact) {
        setOpenModalWithContactExpanded(true);
        setModalProfileId(targetProfile.profileId);
      }
    } catch (err) {
      setConfirmError((err as Error).message || "Unable to complete action.");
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
  };

  const isMatchesTabSection =
    activeTab === "open" || activeTab === "received" || activeTab === "sent";
  const currentSectionMeta = SECTION_META[activeTab];

  const modalItem = modalProfileId
    ? items.find((i) => i.profile.profileId === modalProfileId) ?? null
    : null;

  const renderPrimaryContactOrInterest = (
    profile: CandidateProfileCardDto,
    isLinked: boolean,
    contactEnabled: boolean,
    isContacted: boolean,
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
              disabled={confirmBusy}
              onClick={() =>
                requestAllianceAction("CONTACT", profile, { openModalAfterContact: true })
              }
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
          disabled={confirmBusy}
          onClick={() => requestAllianceAction("SEND_INTEREST", profile)}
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
          disabled={confirmBusy}
          onClick={() =>
            requestAllianceAction("CONTACT", profile, { openModalAfterContact: true })
          }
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
            disabled={confirmBusy}
            onClick={() => requestDeletePrivateProfile(profile)}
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
            disabled={confirmBusy}
            onClick={() => requestAllianceAction("UNHIDE", profile)}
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
            "open"
          )}
          <button
            type="button"
            className={styles.actionBtnSecondary}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction(isSaved ? "UNSAVE" : "SAVE", profile)}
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
            onClick={() => requestAllianceAction("HIDE", profile)}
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
              disabled={confirmBusy}
              onClick={() => requestAllianceAction("ACCEPT_INTEREST", profile)}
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
              onClick={() =>
                requestAllianceAction("CONTACT", profile, { openModalAfterContact: true })
              }
            >
              <PhoneCall size={14} aria-hidden="true" />
              Contact
            </button>
          )}
          <button
            type="button"
            className={styles.actionBtnSecondary}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction(isSaved ? "UNSAVE" : "SAVE", profile)}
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
            onClick={() => requestAllianceAction("HIDE", profile)}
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
              onClick={() => requestAllianceAction("CANCEL_INTEREST", profile)}
            >
              <XCircle size={14} aria-hidden="true" />
              Cancel Interest
            </button>
          )}
          <button
            type="button"
            className={styles.actionBtnSecondary}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction(isSaved ? "UNSAVE" : "SAVE", profile)}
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
              disabled={confirmBusy || !contactEnabled}
              title={
                contactEnabled
                  ? "Mark contact initiated"
                  : "Contact is enabled after interest is accepted"
              }
              onClick={() =>
                requestAllianceAction("CONTACT", profile, { openModalAfterContact: true })
              }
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
                "saved"
              )
            : null}
          <button
            type="button"
            className={styles.actionBtnSecondary}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction("UNSAVE", profile)}
          >
            <BookmarkCheck size={14} aria-hidden="true" />
            Remove from Saved
          </button>
          <button
            type="button"
            className={styles.actionBtnDanger}
            disabled={confirmBusy}
            onClick={() => requestAllianceAction("HIDE", profile)}
          >
            <EyeOff size={14} aria-hidden="true" />
            Hide
          </button>
        </>
      );
    }

    // Contacted: non-clickable status badge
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
          disabled={confirmBusy}
          onClick={() => requestAllianceAction(isSaved ? "UNSAVE" : "SAVE", profile)}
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
          onClick={() => requestAllianceAction("HIDE", profile)}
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
      ) : (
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

      {/* Compact Listing Toolbar: Show All / Custom Range Filter dropdown + Add Private Profile */}
      {activeTab !== "hidden" && (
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

            <span className={styles.activeFilterSummary} data-testid="active-filter-summary">
              {describeBirthFilter(appliedFilter)}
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
              ? "Save profiles from Open or click Add Private Profile to keep personal candidate notes visible only to you."
              : activeTab === "hidden"
                ? "Profiles you hide from Open or Saved will appear here. Only you can see your hidden profiles, and you can restore them anytime with Unhide."
                : activeTab === "contacted"
                  ? "Profiles you contact through an accepted interest or available contact details will appear here."
                  : "Try adjusting your birth year/month filter or click Show All to view all eligible profiles."}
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
              showStatusBadge={true}
              onNameClick={(clickedProfile) => {
                setOpenModalWithContactExpanded(false);
                setModalProfileId(clickedProfile.profileId);
              }}
              actions={renderSectionActions(item)}
            />
          ))}
        </div>
      )}

      {/* Shared 6-Row Profile View Modal */}
      <ProfileViewModal
        profile={modalItem?.profile ?? null}
        onClose={() => {
          setModalProfileId(null);
          setOpenModalWithContactExpanded(false);
        }}
        showStatusBadge={true}
        showLinkageBadge={!modalItem?.isPrivateProfile}
        defaultContactOpen={openModalWithContactExpanded}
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
        key={modalItem ? `${modalItem.profile.profileId}-${openModalWithContactExpanded ? "c1" : "c0"}` : "modal-closed"}
      />

      {/* Global Reusable In-App Confirmation Modal */}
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

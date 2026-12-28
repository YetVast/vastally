"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import { AddProfileModal } from "@/components/add-profile/AddProfileModal";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { LoadingOverlay, useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { useNotification } from "@/components/ui/NotificationToast";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import {
  describeMatchAction,
  getContactState,
  type ActionTexts,
} from "@/lib/seeker/match-actions";
import { MATCH_TABS } from "@/lib/seeker/match-tabs";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type {
  AllianceActionType,
  AllianceViewerDto,
  CandidateProfileCardDto,
  MatchesResponseDto,
  MatchListItemDto,
  MatchSectionTab,
} from "@/types/alliance";
import { AllianceActivityPanel } from "./AllianceActivityPanel";
import { MatchActions } from "./MatchActions";
import { ALL_BIRTH_DATES, MatchesToolbar, type MatchesView } from "./MatchesToolbar";
import { AllianceNoteComposer } from "./NoteComposer";
import { ProfileViewModal } from "./ProfileViewModal";
import { SeekerProfileView } from "./SeekerProfileView";
import styles from "./MatchesClient.module.css";

const PAGE_SIZE = 50;

const TAB_LABELS: Record<MatchSectionTab, string> = {
  open: "Open Profiles",
  received: "Received Interests",
  sent: "Sent Interests",
  contacted: "Contacted Profiles",
  saved: "Saved Profiles",
  hidden: "Hidden Profiles",
};

const EMPTY_TEXTS: Partial<Record<MatchSectionTab, string>> = {
  saved:
    "Save profiles from Open or click Add Private Profile to keep personal candidate notes visible only to you.",
  hidden: "No hidden profiles. Profiles you hide will appear here and can be restored anytime.",
  contacted: "No contacted profiles yet.",
};
const DEFAULT_EMPTY_TEXT =
  "Try adjusting your filter or click Show All to view all eligible profiles.";

interface MatchesClientProps {
  unitSlug: string;
  unitDisplayName: string;
  initialData: MatchesResponseDto;
}

interface PendingAction {
  action: AllianceActionType;
  profile: CandidateProfileCardDto;
  texts: ActionTexts;
  closesProfile?: boolean;
}

const toView = (data: MatchesResponseDto): MatchesView => ({
  tab: data.tab,
  birth: data.appliedFilter.mode === "range" ? data.appliedFilter : ALL_BIRTH_DATES,
  isQuickFilter: false,
  search: "",
  entryType: "all",
  linkage: "all",
  sort: data.appliedSort ?? "default",
  limit: PAGE_SIZE,
});

function toQuery({ tab, birth, search, entryType, linkage, sort, limit }: MatchesView): string {
  return new URLSearchParams({
    tab,
    filterMode: birth.mode,
    ...(birth.startYearMonth ? { start: birth.startYearMonth } : {}),
    ...(birth.endYearMonth ? { end: birth.endYearMonth } : {}),
    ...(search ? { search } : {}),
    entryType,
    linkage,
    sort,
    limit: String(limit),
  }).toString();
}

/** The menu in the page header shows the same section as this page. */
function tellNavbar(tab: MatchSectionTab) {
  window.dispatchEvent(new CustomEvent("vmv:matches-tab-change", { detail: { tab } }));
}

export function MatchesClient({ unitSlug, unitDisplayName, initialData }: MatchesClientProps) {
  const paths = unitPaths(unitSlug);
  const shareUnit = { unitSlug, unitDisplayName };
  const { notify } = useNotification();
  const { startLoading, stopLoading, beginNavigationLoading, endNavigationLoading, runWithLoading, showError } =
    useLoadingOverlay();

  const [view, setView] = useState(() => toView(initialData));
  const [data, setData] = useState(initialData);
  const [loadingMessage, setLoadingMessage] = useState("");
  const viewRef = useRef(view);
  viewRef.current = view;
  const requestRef = useRef<AbortController | null>(null);

  // The open profile is kept apart from the list, so it stays open when an action such as Hide
  // takes it off the list.
  const [opened, setOpened] = useState<MatchListItemDto | null>(null);
  const [contactOpen, setContactOpen] = useState(false);
  const [notesAdded, setNotesAdded] = useState(0);

  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [editChoice, setEditChoice] = useState<MatchListItemDto | null>(null);
  const [addProfileOpen, setAddProfileOpen] = useState(false);

  const { tab } = view;
  const { primaryProfile, items, allOwnProfilesCount } = data;
  const loading = Boolean(loadingMessage);

  const openProfile = (item: MatchListItemDto | null) => {
    setOpened(item);
    setContactOpen(false);
    setNotesAdded(0);
  };

  /**
   * Asks for the list that belongs to a view, replacing any request still under way. Answers what
   * went wrong, or `null`. Without a message the current list stays visible in the meantime.
   */
  const load = useCallback(
    async (next: MatchesView, message?: string): Promise<string | null> => {
      const previous = viewRef.current;
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      setView(next);
      setLoadingMessage(message ?? "");
      const token = message ? startLoading(message) : null;
      try {
        const result = await apiJson<MatchesResponseDto>(
          `${unitPaths(unitSlug).api}/matches?${toQuery(next)}`,
          { signal: controller.signal, errorMessage: "Unable to load profiles." }
        );
        if (controller.signal.aborted) return null;
        setData(result);
        return result.filterError || null;
      } catch (error) {
        if (controller.signal.aborted) return null;
        const reason = errorMessage(error, "Unable to load profiles.");
        showError(reason, "Unable to Load Profiles");
        setView(previous); // The list still shows the previous section.
        return reason;
      } finally {
        if (token !== null) stopLoading(token);
        if (!controller.signal.aborted) {
          setLoadingMessage("");
          endNavigationLoading();
        }
      }
    },
    [unitSlug, startLoading, stopLoading, showError, endNavigationLoading]
  );
  const refresh = useCallback(() => load(viewRef.current), [load]);

  // The server sent a new list, for example after a click in the page header.
  useEffect(() => {
    requestRef.current?.abort();
    setLoadingMessage("");
    endNavigationLoading();
    setView(toView(initialData));
    setData(initialData);
    openProfile(null);
    return () => requestRef.current?.abort();
  }, [initialData, endNavigationLoading]);

  useEffect(() => tellNavbar(tab), [tab]);

  useEffect(() => {
    const onTabStarting = (event: Event) => {
      const { detail } = event as CustomEvent<{ tab?: MatchSectionTab; label?: string }>;
      openProfile(null);
      setLoadingMessage(`Loading ${detail?.label ?? "profiles"}...`);
      if (detail?.tab) setView({ ...viewRef.current, tab: detail.tab });
    };
    const onPopState = () => {
      const requested = new URLSearchParams(window.location.search).get("tab")?.toLowerCase();
      const next = MATCH_TABS.find((candidate) => candidate === requested);
      if (!next) return;
      const message = `Loading ${TAB_LABELS[next]}...`;
      beginNavigationLoading(message);
      void load(
        { ...viewRef.current, tab: next, birth: ALL_BIRTH_DATES, isQuickFilter: false },
        message
      );
    };
    // Sharing a profile saves it, so the list and the counts can be out of date.
    const onSavedChanged = () => void refresh();
    window.addEventListener("vmv:matches-tab-starting", onTabStarting);
    window.addEventListener("popstate", onPopState);
    window.addEventListener("vmv:saved-profiles-changed", onSavedChanged);
    return () => {
      window.removeEventListener("vmv:matches-tab-starting", onTabStarting);
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("vmv:saved-profiles-changed", onSavedChanged);
    };
  }, [beginNavigationLoading, load, refresh]);

  const selectTab = (next: MatchSectionTab) => {
    openProfile(null);
    const url = `${paths.matches}?tab=${next}`;
    if (`${window.location.pathname}${window.location.search}` !== url) {
      window.history.pushState(null, "", url);
    }
    void load({ ...view, tab: next, limit: PAGE_SIZE }, `Loading ${TAB_LABELS[next]}...`);
  };

  /** Shows the profile first, and then the question on top of it. */
  const askFor = (action: AllianceActionType, item: MatchListItemDto) => {
    if (busy) return;
    if (opened?.profile.profileId !== item.profile.profileId) setOpened(item);
    if (action === "CONTACT") setContactOpen(true);
    setActionError("");
    setPending({
      action,
      profile: item.profile,
      texts: describeMatchAction(action, item.profile),
    });
  };

  const askToDeleteSaved = ({ profile }: MatchListItemDto) => {
    setEditChoice(null);
    setActionError("");
    setPending({
      action: "UNSAVE",
      profile,
      closesProfile: true,
      texts: {
        title: "Delete Saved Profile?",
        question: `Remove "${profile.fullName}" from your Saved Profiles list? This only removes your saved record and will NOT delete the original candidate profile, biodata, photos, or documents.`,
        confirmLabel: "Delete",
        progress: "Removing saved profile...",
        done: `"${profile.fullName}" removed from Saved Profiles.`,
        isDestructive: true,
      },
    });
  };

  const confirmPending = async () => {
    if (!pending || busy) return;
    const { action, profile, texts, closesProfile } = pending;
    setBusy(true);
    setActionError("");
    try {
      await runWithLoading(
        texts.progress,
        async () => {
          const result = await apiJson<{
            targetProfile: CandidateProfileCardDto;
            alliance: AllianceViewerDto;
          }>(`${paths.api}/alliances/action`, {
            body: {
              action,
              // Private profiles belong to their author and have no other side.
              actorProfileId: profile.isPrivateProfile
                ? profile.profileId
                : primaryProfile?.profileId,
              targetProfileId: profile.profileId,
            },
            errorMessage: "Unable to complete action.",
          });
          setPending(null);
          setOpened(
            closesProfile
              ? null
              : {
                  profile: result.targetProfile,
                  alliance: result.alliance,
                  isPrivateProfile: result.targetProfile.isPrivateProfile,
                }
          );
          notify({ type: "success", message: texts.done });
          await refresh();
        },
        { errorTitle: "Action Failed", key: `alliance-${action}-${profile.profileId}` }
      );
    } catch (error) {
      setActionError(errorMessage(error, "Unable to complete action."));
    } finally {
      setBusy(false);
    }
  };

  /** Shows changed notes at once, both in the open profile and in the list behind it. */
  const showAlliance = (profileId: string, alliance: AllianceViewerDto) => {
    const update = (item: MatchListItemDto) =>
      item.profile.profileId === profileId ? { ...item, alliance } : item;
    setData((current) => ({ ...current, items: current.items.map(update) }));
    setOpened((current) => current && update(current));
  };

  const needsOwnProfile = tab !== "saved" && tab !== "hidden";
  const privateProfileHref = `${paths.addProfile}?mode=private`;
  const openAddProfile = (event: React.MouseEvent) => {
    const opensNewTab = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (opensNewTab || event.button !== 0) return;
    event.preventDefault();
    setAddProfileOpen(true);
  };

  const renderActions = (item: MatchListItemDto, place: "card" | "window") => (
    <MatchActions
      item={item}
      tab={tab}
      place={place}
      disabled={busy}
      onAction={(action) => askFor(action, item)}
      onEditPrivate={() => {
        setOpened(item);
        setEditChoice(item);
      }}
    />
  );

  const renderList = () => {
    if (loading) return <LoadingOverlay visible message={loadingMessage} mode="inline" />;
    if (needsOwnProfile && allOwnProfilesCount === 0) {
      return (
        <div className={styles.emptyCard}>
          <Sparkles size={32} color="var(--primary)" aria-hidden="true" />
          <h2 className={styles.emptyTitle}>Create a profile to start matching</h2>
          <p className={styles.emptyText}>
            Matching operates on candidate profiles. Add a Bride or Groom profile under your account
            and designate it as Primary to view eligible matches.
          </p>
          <Link href={paths.addProfile} className={styles.primaryLinkBtn} onClick={openAddProfile}>
            Add Profile
          </Link>
        </div>
      );
    }
    if (needsOwnProfile && !primaryProfile) {
      const isOne = allOwnProfilesCount === 1;
      return (
        <div className={styles.emptyCard}>
          <AlertCircle size={32} color="var(--primary)" aria-hidden="true" />
          <h2 className={styles.emptyTitle}>No active primary profile</h2>
          <p className={styles.emptyText}>
            You have {allOwnProfilesCount} registered {isOne ? "profile" : "profiles"}, but{" "}
            {isOne ? "it is not" : "none are"} currently eligible to be set as Primary. Reactivate a
            profile in My Profile or add a new active profile.
          </p>
          <div className={styles.emptyActions}>
            <Link href={paths.myProfile} className={styles.primaryLinkBtn}>
              Go to My Profile
            </Link>
            <Link
              href={paths.addProfile}
              className={styles.filterBtnSecondary}
              onClick={openAddProfile}
            >
              Add Profile
            </Link>
          </div>
        </div>
      );
    }
    if (items.length === 0) {
      return (
        <div className={styles.emptyCard}>
          <h2 className={styles.emptyTitle}>No profiles found</h2>
          <p className={styles.emptyText}>{EMPTY_TEXTS[tab] ?? DEFAULT_EMPTY_TEXT}</p>
          {tab === "saved" && (
            <Link href={privateProfileHref} className={styles.primaryLinkBtn}>
              <Plus size={15} aria-hidden="true" />
              Add Private Profile
            </Link>
          )}
        </div>
      );
    }
    // Contacted candidates are listed by name only; everything else is in the profile window.
    const namesOnly = tab === "contacted";
    const remaining = data.totalItems - items.length;
    return (
      <>
        <div
          className={namesOnly ? styles.listStackCompact : styles.listStack}
          data-testid={`matches-list-${tab}`}
        >
          {items.map((item) => (
            <SeekerProfileView
              key={item.profile.profileId}
              profile={item.profile}
              showProfileTypeBadge
              showStatusBadge
              showLinkageBadge={!item.isPrivateProfile}
              onNameClick={() => openProfile(item)}
              {...(namesOnly
                ? { titleOnly: true }
                : { hideInlineDetails: true, shareUnit, actions: renderActions(item, "card") })}
            />
          ))}
        </div>
        {remaining > 0 && (
          <button
            type="button"
            className={styles.showMoreBtn}
            onClick={() => load({ ...view, limit: view.limit + PAGE_SIZE })}
            data-testid="matches-show-more-btn"
          >
            Show More ({remaining} more)
          </button>
        )}
      </>
    );
  };

  const canAskForContact =
    opened !== null && getContactState(opened.profile, opened.alliance) === "available";

  return (
    <div className={styles.container} aria-label={`Matches in ${unitDisplayName}`}>
      <MatchesToolbar
        view={view}
        counts={data.counts}
        primaryProfile={primaryProfile}
        loading={loading}
        filterError={data.filterError ?? ""}
        addPrivateProfileHref={privateProfileHref}
        onSelectTab={selectTab}
        onChange={(change, message) => load({ ...view, ...change, limit: PAGE_SIZE }, message)}
      />

      {renderList()}

      <ProfileViewModal
        key={opened ? `${opened.profile.profileId}-${contactOpen}` : "closed"}
        profile={opened?.profile ?? null}
        viewerRole="SEEKER"
        showContactOption
        showNotesSection
        shareUnit={shareUnit}
        forceNotesOpen={notesAdded > 0}
        onClose={() => openProfile(null)}
        showStatusBadge
        showLinkageBadge={!opened?.isPrivateProfile}
        defaultContactOpen={contactOpen}
        actions={opened && renderActions(opened, "window")}
        contactState={opened ? getContactState(opened.profile, opened.alliance) : undefined}
        onContactOptionClick={canAskForContact ? () => askFor("CONTACT", opened) : undefined}
        expandedFooter={
          opened?.alliance && (
            <AllianceActivityPanel
              alliance={opened.alliance}
              unitSlug={unitSlug}
              onChange={(next) => showAlliance(opened.profile.profileId, next)}
            />
          )
        }
        notesFooter={
          opened && (
            <AllianceNoteComposer
              unitSlug={unitSlug}
              targetProfileId={opened.profile.profileId}
              allianceId={opened.alliance?.allianceId}
              onNoteAdded={(next, autoSaved) => {
                showAlliance(opened.profile.profileId, next);
                setNotesAdded((count) => count + 1);
                if (autoSaved) void refresh();
              }}
            />
          )
        }
      />

      {editChoice && (
        <div
          className={styles.editPopupBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="saved-edit-popup-title"
          data-testid="saved-edit-popup-modal"
          onClick={() => setEditChoice(null)}
        >
          <div className={styles.editPopupDialog} onClick={(event) => event.stopPropagation()}>
            <div className={styles.editPopupHeader}>
              <h2 id="saved-edit-popup-title" className={styles.editPopupTitle}>
                {editChoice.profile.fullName}
              </h2>
              <button
                type="button"
                className={styles.editPopupCloseBtn}
                aria-label="Close edit options"
                onClick={() => setEditChoice(null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <p className={styles.editPopupSubtitle}>Choose an action for this saved profile.</p>
            <div className={styles.editPopupActions}>
              <Link
                href={`${paths.editBioData(editChoice.profile.profileId)}?from=saved`}
                className={styles.actionBtnPrimary}
                data-testid="saved-edit-profile-option"
                onClick={() => setEditChoice(null)}
              >
                <Pencil size={14} aria-hidden="true" />
                Edit Profile
              </Link>
              <button
                type="button"
                className={styles.actionBtnDanger}
                disabled={busy}
                data-testid="saved-delete-profile-option"
                onClick={() => askToDeleteSaved(editChoice)}
              >
                <Trash2 size={14} aria-hidden="true" />
                Delete Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {pending && (
        <ConfirmModal
          open
          title={pending.texts.title}
          message={pending.texts.question}
          confirmLabel={pending.texts.confirmLabel}
          variant={pending.texts.isDestructive ? "danger" : "primary"}
          busy={busy}
          errorMessage={actionError}
          onConfirm={confirmPending}
          onCancel={() => setPending(null)}
          testId="matches-action-confirm-modal"
        />
      )}

      <AddProfileModal
        open={addProfileOpen}
        onClose={() => setAddProfileOpen(false)}
        unitSlug={unitSlug}
      />
    </div>
  );
}

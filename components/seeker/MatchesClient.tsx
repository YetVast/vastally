"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  EyeOff,
  Heart,
  HeartHandshake,
  Pencil,
  PhoneCall,
  Plus,
  SearchX,
  Send,
  Star,
  Trash2,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { AddProfileLink } from "@/components/add-profile/AddProfileLink";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadingOverlay, useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { Modal } from "@/components/ui/Modal";
import { useNotification } from "@/components/ui/NotificationToast";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import {
  describeMatchAction,
  getContactState,
  type ActionTexts,
} from "@/lib/seeker/match-actions";
import { MATCH_TABS } from "@/lib/seeker/match-tabs";
import { useResetOnChange } from "@/lib/ui/useResetOnChange";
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

const EMPTY_SECTIONS: Record<MatchSectionTab, { icon: LucideIcon; title: string; text: string }> = {
  open: {
    icon: Heart,
    title: "No matches yet",
    text: "New profiles appear here as soon as the bureau adds them.",
  },
  received: {
    icon: HeartHandshake,
    title: "No interests received yet",
    text: "When a family is interested in your profile, you find them here and can accept.",
  },
  sent: {
    icon: Send,
    title: "No interests sent yet",
    text: "Look through the open profiles and press Send Interest on the ones you like.",
  },
  contacted: {
    icon: PhoneCall,
    title: "No contacted profiles yet",
    text: "When you ask for the contact details of a family, their profile moves here.",
  },
  saved: {
    icon: Bookmark,
    title: "Nothing saved yet",
    text: "Press Save on a profile to keep it here. You can also add a private profile that only you can see.",
  },
  hidden: {
    icon: EyeOff,
    title: "No hidden profiles",
    text: "Profiles you hide move here, and you can bring them back at any time.",
  },
};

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

/** A section with nothing filtered out. */
const wholeSection = (tab: MatchSectionTab): MatchesView => ({
  tab,
  birth: ALL_BIRTH_DATES,
  isQuickFilter: false,
  search: "",
  entryType: "all",
  linkage: "all",
  sort: "default",
  limit: PAGE_SIZE,
});

const isFiltered = (view: MatchesView) =>
  Boolean(view.search) ||
  view.birth.mode !== "all" ||
  view.entryType !== "all" ||
  view.linkage !== "all";

const toView = (data: MatchesResponseDto): MatchesView => ({
  ...wholeSection(data.tab),
  birth: data.appliedFilter.mode === "range" ? data.appliedFilter : ALL_BIRTH_DATES,
  sort: data.appliedSort ?? "default",
});

/** The section that the address of the page asks for, if it names one. */
function sectionInAddress(): MatchSectionTab | undefined {
  const requested = new URLSearchParams(window.location.search).get("tab")?.toLowerCase();
  return MATCH_TABS.find((candidate) => candidate === requested);
}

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
  const { beginNavigationLoading, endNavigationLoading, runWithLoading, showError } =
    useLoadingOverlay();

  const [view, setView] = useState(() => toView(initialData));
  const [data, setData] = useState(initialData);
  const [loadingMessage, setLoadingMessage] = useState("");
  const viewRef = useRef(view);
  useLayoutEffect(() => {
    viewRef.current = view;
  }, [view]);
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
      if (message) beginNavigationLoading(message);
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
        if (!controller.signal.aborted) {
          setLoadingMessage("");
          endNavigationLoading();
        }
      }
    },
    [unitSlug, showError, beginNavigationLoading, endNavigationLoading]
  );
  const refresh = useCallback(() => load(viewRef.current), [load]);

  // The server sent a new list.
  useResetOnChange(initialData, () => {
    setLoadingMessage("");
    setView(toView(initialData));
    setData(initialData);
    openProfile(null);
  });
  useEffect(() => {
    endNavigationLoading();
    return () => requestRef.current?.abort();
  }, [initialData, endNavigationLoading]);

  useEffect(() => tellNavbar(tab), [tab]);

  const openSection = useCallback(
    (next: MatchesView) => {
      setOpened(null);
      const url = `${unitPaths(unitSlug).matches}?tab=${next.tab}`;
      if (`${window.location.pathname}${window.location.search}` !== url) {
        window.history.pushState(null, "", url);
      }
      void load(next, `Loading ${TAB_LABELS[next.tab]}...`);
    },
    [unitSlug, load]
  );

  useEffect(() => {
    const onTabRequest = (event: Event) => {
      event.preventDefault();
      openSection(wholeSection((event as CustomEvent<{ tab: MatchSectionTab }>).detail.tab));
    };
    // Sections are opened without the server's help, so what it sent can be another section than
    // the one that the Back button returns to.
    const followAddress = () => {
      const tab = sectionInAddress();
      if (tab && tab !== viewRef.current.tab) {
        void load(wholeSection(tab), `Loading ${TAB_LABELS[tab]}...`);
      }
    };
    // Sharing a profile saves it, so the list and the counts can be out of date.
    const onSavedChanged = () => void refresh();
    followAddress();
    window.addEventListener("vmv:matches-tab-request", onTabRequest);
    window.addEventListener("popstate", followAddress);
    window.addEventListener("vmv:saved-profiles-changed", onSavedChanged);
    return () => {
      window.removeEventListener("vmv:matches-tab-request", onTabRequest);
      window.removeEventListener("popstate", followAddress);
      window.removeEventListener("vmv:saved-profiles-changed", onSavedChanged);
    };
  }, [load, openSection, refresh]);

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
    // Contacted candidates are listed by name only; everything else is in the profile window.
    const namesOnly = tab === "contacted";
    if (loading) {
      return (
        <LoadingOverlay
          visible
          message={loadingMessage}
          mode="inline"
          outline={namesOnly ? "rows" : "cards"}
        />
      );
    }
    if (needsOwnProfile && allOwnProfilesCount === 0) {
      return (
        <EmptyState
          icon={UserPlus}
          title="Create a profile to start matching"
          actions={
            <AddProfileLink unitSlug={unitSlug} className={styles.primaryLinkBtn}>
              <Plus size={16} aria-hidden="true" />
              Add Profile
            </AddProfileLink>
          }
        >
          Add the profile of a Bride or a Groom to your account, and the profiles that fit appear
          here.
        </EmptyState>
      );
    }
    if (needsOwnProfile && !primaryProfile) {
      const isOne = allOwnProfilesCount === 1;
      return (
        <EmptyState
          icon={Star}
          title="No active primary profile"
          actions={
            <>
              <Link href={paths.myProfile} className={styles.primaryLinkBtn}>
                Go to My Profile
              </Link>
              <AddProfileLink unitSlug={unitSlug} className={styles.secondaryLinkBtn}>
                Add Profile
              </AddProfileLink>
            </>
          }
        >
          You have {allOwnProfilesCount} {isOne ? "profile" : "profiles"}, but{" "}
          {isOne ? "it is" : "all of them are"} deactivated. Activate one in My Profile, or add a new
          one, to see matches.
        </EmptyState>
      );
    }
    if (items.length === 0) {
      if (isFiltered(view)) {
        return (
          <EmptyState
            icon={SearchX}
            title="No profiles found"
            testId="matches-empty-filtered"
            actions={
              <button
                type="button"
                className={styles.secondaryLinkBtn}
                onClick={() => load(wholeSection(tab), "Loading all profiles...")}
              >
                Show All
              </button>
            }
          >
            Nothing here fits what you searched or filtered for.
          </EmptyState>
        );
      }
      const { icon, title, text } = EMPTY_SECTIONS[tab];
      return (
        <EmptyState
          icon={icon}
          title={title}
          testId={`matches-empty-${tab}`}
          actions={
            tab === "saved" ? (
              <Link href={privateProfileHref} className={styles.primaryLinkBtn}>
                <Plus size={16} aria-hidden="true" />
                Add Private Profile
              </Link>
            ) : tab === "sent" ? (
              <button
                type="button"
                className={styles.primaryLinkBtn}
                onClick={() => openSection(wholeSection("open"))}
              >
                See open profiles
              </button>
            ) : undefined
          }
        >
          {text}
        </EmptyState>
      );
    }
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
                : { shareUnit, actions: renderActions(item, "card") })}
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
    <div className={styles.container}>
      <h1 className="vmvReadAloud">Matches in {unitDisplayName}</h1>
      <MatchesToolbar
        view={view}
        counts={data.counts}
        primaryProfile={primaryProfile}
        loading={loading}
        filterError={data.filterError ?? ""}
        addPrivateProfileHref={privateProfileHref}
        onSelectTab={(next) => openSection({ ...view, tab: next, limit: PAGE_SIZE })}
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
        <Modal
          title={editChoice.profile.fullName}
          closeLabel="Close edit options"
          onClose={() => setEditChoice(null)}
          isCompact
          maxWidth={400}
          testId="saved-edit-popup-modal"
        >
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
        </Modal>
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

    </div>
  );
}

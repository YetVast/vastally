"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, PhoneCall } from "lucide-react";
import {
  AllianceActivityPanel,
  AllianceNoteComposer,
  AnonymousNoteComposer,
} from "@/components/seeker/AllianceActivityPanel";
import { ProfileViewModal } from "@/components/seeker/ProfileViewModal";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { useNotification } from "@/components/ui/NotificationToast";
import type { ShareUnitContext } from "@/lib/seeker/share";
import type {
  AllianceTimelineEntry,
  AllianceViewerDto,
  CandidateProfileCardDto,
} from "@/types/alliance";
import styles from "./SharedProfileClient.module.css";

interface SharedProfileClientProps {
  initialProfile: CandidateProfileCardDto;
  initialAlliance: AllianceViewerDto | null;
  viewerRole: "SEEKER" | "UNIT_ADMIN";
  isPrivateProfile: boolean;
  canEdit: boolean;
  editHref: string | null;
  actorProfileId: string | null;
  apiBasePath: string;
  returnHref: string;
  shareUnit: ShareUnitContext;
  actionCsrfToken: string;
  commentCsrfToken: string;
  /** True when opened via a valid capability share link (no account required). */
  anonymousShareMode?: boolean;
  /** Raw opaque capability token bound strictly to this profile for anonymous note submission. */
  anonymousShareToken?: string;
  /** True when the token permits submitting anonymous notes (false for read-only selective links). */
  allowAnonymousNotes?: boolean;
  /** True when the token restricts visibility strictly to author-selected items and photos. */
  selectiveShareMode?: boolean;
  /** True when the author explicitly selected one or more Contact Details rows. */
  hasSelectedContacts?: boolean;
}

/**
 * Standalone shared profile experience rendered at `/[unitSlug]/profile/[profileId]`.
 * Reuses the SINGLE shared ProfileViewModal (which wraps SeekerProfileView) with zero
 * Matches list, Contacted list, Saved/Hidden lists, or UnitAdmin dashboard content.
 *
 * In `anonymousShareMode`, strictly hides existing notes, account controls, Save/Hide/Edit,
 * Contact actions, and Share actions. When `allowAnonymousNotes` is true, renders the sticky
 * anonymous note composer; when `selectiveShareMode` is true, auto-expands the selected details.
 */
export function SharedProfileClient({
  initialProfile,
  initialAlliance,
  viewerRole,
  isPrivateProfile,
  canEdit,
  editHref,
  actorProfileId,
  apiBasePath,
  returnHref,
  shareUnit,
  actionCsrfToken,
  commentCsrfToken,
  anonymousShareMode = false,
  anonymousShareToken = "",
  allowAnonymousNotes = true,
  selectiveShareMode = false,
  hasSelectedContacts = false,
}: SharedProfileClientProps) {
  const router = useRouter();
  const { notify } = useNotification();
  const { runWithLoading } = useLoadingOverlay();

  const [profile, setProfile] = useState<CandidateProfileCardDto>(initialProfile);
  const [alliance, setAlliance] = useState<AllianceViewerDto | null>(initialAlliance);
  const [noteAddedTick, setNoteAddedTick] = useState(0);
  const [contactConfirmOpen, setContactConfirmOpen] = useState(false);
  const [contactBusy, setContactBusy] = useState(false);
  const [contactError, setContactError] = useState("");
  const [anonymousClosed, setAnonymousClosed] = useState(false);

  const handleClose = () => {
    if (anonymousShareMode) {
      setAnonymousClosed(true);
      return;
    }
    router.push(returnHref);
  };

  if (anonymousShareMode && anonymousClosed) {
    return (
      <div className={styles.pageContainer} data-testid="shared-profile-anonymous-closed">
        <div className={styles.statusCard}>
          <h1 className={styles.statusTitle}>{profile.fullName}</h1>
          <p className={styles.statusMessage}>
            You have closed this shared profile view. Reopen it to review the profile or submit
            a note.
          </p>
          <button
            type="button"
            className={styles.statusAction}
            onClick={() => setAnonymousClosed(false)}
          >
            View Profile Again
          </button>
        </div>
      </div>
    );
  }

  const canContact =
    !anonymousShareMode &&
    viewerRole === "SEEKER" &&
    !isPrivateProfile &&
    !canEdit &&
    !alliance?.contacted &&
    Boolean(actorProfileId) &&
    (profile.hasLinkedAccount
      ? Boolean(alliance?.contactEnabled || alliance?.interestState === "ACCEPTED")
      : Boolean(profile.hasAvailableContactInfo));

  const handleConfirmContact = async () => {
    if (!canContact || !actorProfileId || contactBusy) return;
    setContactBusy(true);
    setContactError("");
    try {
      await runWithLoading(
        "Sending contact request...",
        async () => {
          const res = await fetch(`${apiBasePath}/alliances/action`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-csrf-token": actionCsrfToken,
            },
            body: JSON.stringify({
              action: "CONTACT",
              actorProfileId,
              targetProfileId: profile.profileId,
              csrfToken: actionCsrfToken,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data?.error || "Unable to complete contact request.");
          }
          if (data.targetProfile) {
            setProfile(data.targetProfile as CandidateProfileCardDto);
          }
          if (data.alliance) {
            setAlliance(data.alliance as AllianceViewerDto);
          }
          setContactConfirmOpen(false);
          notify({
            type: "success",
            message: `Contact recorded for ${profile.fullName}. Authorized contact details are unlocked.`,
          });
        },
        { errorTitle: "Action Failed", key: `shared-contact-${profile.profileId}` }
      );
    } catch (err) {
      const msg = (err as Error).message || "Unable to complete contact request.";
      setContactError(msg);
      notify({ type: "error", message: msg });
    } finally {
      setContactBusy(false);
    }
  };

  const handleCommentsUpdated = (
    allianceId: string,
    nextPrivateEntries: AllianceTimelineEntry[]
  ) => {
    setAlliance((prev) =>
      prev && prev.allianceId === allianceId
        ? { ...prev, myPrivateEntries: nextPrivateEntries }
        : prev
    );
  };

  const handleAllianceUpdated = (
    nextAlliance: AllianceViewerDto,
    nextPrivateEntries: AllianceTimelineEntry[]
  ) => {
    setAlliance({
      ...nextAlliance,
      myPrivateEntries: nextPrivateEntries,
    });
  };

  return (
    <div
      className={styles.pageContainer}
      data-testid={anonymousShareMode ? "shared-profile-anonymous-page" : "shared-profile-page"}
    >
      <ProfileViewModal
        profile={profile}
        viewerRole={anonymousShareMode ? "PUBLIC" : viewerRole}
        showContactOption={
          anonymousShareMode ? hasSelectedContacts : viewerRole === "SEEKER"
        }
        defaultContactOpen={anonymousShareMode && hasSelectedContacts}
        defaultDetailsOpen={anonymousShareMode && selectiveShareMode ? true : undefined}
        showShareOption={!anonymousShareMode}
        allowPublicNotesOption={!anonymousShareMode}
        showNotesSection={anonymousShareMode ? allowAnonymousNotes : true}
        showStatusBadge={true}
        showLinkageBadge={
          !anonymousShareMode && !isPrivateProfile && viewerRole === "SEEKER" && !canEdit
        }
        shareUnit={anonymousShareMode ? null : shareUnit}
        forceNotesOpen={!anonymousShareMode && noteAddedTick > 0}
        onClose={handleClose}
        onContactOptionClick={canContact ? () => setContactConfirmOpen(true) : undefined}
        testId="shared-profile-view-modal"
        actions={
          !anonymousShareMode && canEdit && editHref ? (
            <Link href={editHref} className={styles.editActionLink}>
              <Pencil size={14} aria-hidden="true" />
              <span>Edit Profile</span>
            </Link>
          ) : undefined
        }
        contactSectionAction={
          !anonymousShareMode && canContact ? (
            <button
              type="button"
              className={styles.editActionLink}
              disabled={contactBusy}
              onClick={() => setContactConfirmOpen(true)}
            >
              <PhoneCall size={14} aria-hidden="true" />
              <span>Contact</span>
            </button>
          ) : undefined
        }
        expandedFooter={
          anonymousShareMode ? (
            <p
              style={{
                margin: 0,
                padding: "0.85rem 1rem",
                fontSize: "0.84rem",
                color: "var(--muted-foreground)",
                lineHeight: 1.5,
              }}
              data-testid="anonymous-notes-privacy-notice"
            >
              Notes you submit here are shared privately with the person who shared this
              link. Existing notes are private.
            </p>
          ) : alliance ? (
            <AllianceActivityPanel
              alliance={alliance}
              apiBasePath={apiBasePath}
              commentCsrfToken={commentCsrfToken}
              onCommentsUpdated={handleCommentsUpdated}
              hideComposer={true}
            />
          ) : undefined
        }
        notesFooter={
          anonymousShareMode ? (
            allowAnonymousNotes ? (
              <AnonymousNoteComposer
                targetProfileId={profile.profileId}
                apiBasePath={apiBasePath}
                shareToken={anonymousShareToken}
                variant="sticky-footer"
              />
            ) : undefined
          ) : (
            <AllianceNoteComposer
              allianceId={alliance?.allianceId ?? null}
              targetProfileId={profile.profileId}
              apiBasePath={apiBasePath}
              commentCsrfToken={commentCsrfToken}
              currentPrivateEntries={alliance?.myPrivateEntries ?? []}
              onCommentsUpdated={handleCommentsUpdated}
              onAllianceUpdated={handleAllianceUpdated}
              onNoteAdded={() => setNoteAddedTick((n) => n + 1)}
              variant="sticky-footer"
            />
          )
        }
      />

      {!anonymousShareMode && (
        <ConfirmModal
          open={contactConfirmOpen}
          title="Contact Profile?"
          message={`Record contact with ${profile.fullName} and unlock their authorized contact details inside this Profile View?`}
          confirmLabel="Contact"
          cancelLabel="Cancel"
          variant="primary"
          busy={contactBusy}
          errorMessage={contactError}
          onConfirm={handleConfirmContact}
          onCancel={() => {
            if (!contactBusy) {
              setContactConfirmOpen(false);
              setContactError("");
            }
          }}
          testId="shared-profile-contact-confirm"
        />
      )}
    </div>
  );
}

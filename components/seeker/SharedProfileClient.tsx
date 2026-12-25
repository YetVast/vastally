"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, PhoneCall } from "lucide-react";
import { AllianceActivityPanel, AllianceNoteComposer } from "@/components/seeker/AllianceActivityPanel";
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
}

/**
 * Standalone shared profile experience rendered at `/[unitSlug]/profile/[profileId]`.
 * Reuses the SINGLE shared ProfileViewModal (which wraps SeekerProfileView) with zero
 * Matches list, Contacted list, Saved/Hidden lists, or UnitAdmin dashboard content.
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

  const handleClose = () => {
    router.push(returnHref);
  };

  const canContact =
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
    <div className={styles.pageContainer} data-testid="shared-profile-page">
      <ProfileViewModal
        profile={profile}
        viewerRole={viewerRole}
        showContactOption={viewerRole === "SEEKER"}
        showNotesSection={true}
        showStatusBadge={true}
        showLinkageBadge={!isPrivateProfile && viewerRole === "SEEKER" && !canEdit}
        shareUnit={shareUnit}
        forceNotesOpen={noteAddedTick > 0}
        onClose={handleClose}
        onContactOptionClick={canContact ? () => setContactConfirmOpen(true) : undefined}
        testId="shared-profile-view-modal"
        actions={
          canEdit && editHref ? (
            <Link href={editHref} className={styles.editActionLink}>
              <Pencil size={14} aria-hidden="true" />
              <span>Edit Profile</span>
            </Link>
          ) : undefined
        }
        contactSectionAction={
          canContact ? (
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
          alliance ? (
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
        }
      />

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
    </div>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Pencil } from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { useNotification } from "@/components/ui/NotificationToast";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import { describeMatchAction, getContactState } from "@/lib/seeker/match-actions";
import type { ShareUnitContext } from "@/lib/seeker/share";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { AllianceViewerDto, CandidateProfileCardDto } from "@/types/alliance";
import { AllianceActivityPanel } from "./AllianceActivityPanel";
import { AllianceNoteComposer, AnonymousNoteComposer } from "./NoteComposer";
import { SeekerProfileView } from "./SeekerProfileView";
import { SharedProfileFrame } from "./SharedProfileFrame";
import styles from "./SharedProfileClient.module.css";

interface SharedProfileClientProps {
  initialProfile: CandidateProfileCardDto;
  initialAlliance: AllianceViewerDto | null;
  viewerRole: "SEEKER" | "UNIT_ADMIN";
  isPrivateProfile: boolean;
  editHref: string | null;
  /** The member's own profile that asks for contact, if they have one. */
  actorProfileId: string | null;
  returnHref: string;
  returnLabel: string;
  shareUnit: ShareUnitContext;
}

/** A single candidate on a page of their own, for members and bureau admins. */
export function SharedProfileClient({
  initialProfile,
  initialAlliance,
  viewerRole,
  isPrivateProfile,
  editHref,
  actorProfileId,
  returnHref,
  returnLabel,
  shareUnit,
}: SharedProfileClientProps) {
  const { notify } = useNotification();
  const { runWithLoading } = useLoadingOverlay();
  const [profile, setProfile] = useState(initialProfile);
  const [alliance, setAlliance] = useState(initialAlliance);
  const [notesAdded, setNotesAdded] = useState(0);
  const [isAsking, setIsAsking] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  const isMatch = viewerRole === "SEEKER" && !isPrivateProfile && !editHref;
  const contactState = isMatch ? getContactState(profile, alliance) : undefined;
  const canContact = Boolean(actorProfileId) && contactState === "available";
  const contactTexts = describeMatchAction("CONTACT", profile);

  const contact = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setError("");
    try {
      await runWithLoading(
        contactTexts.progress,
        async () => {
          const result = await apiJson<{
            targetProfile: CandidateProfileCardDto;
            alliance: AllianceViewerDto;
          }>(`${unitPaths(shareUnit.unitSlug).api}/alliances/action`, {
            body: { action: "CONTACT", actorProfileId, targetProfileId: profile.profileId },
            errorMessage: "Unable to complete contact request.",
          });
          setProfile(result.targetProfile);
          setAlliance(result.alliance);
          setIsAsking(false);
          notify({ type: "success", message: contactTexts.done });
        },
        { errorTitle: "Action Failed" }
      );
    } catch (problem) {
      setError(errorMessage(problem, "Unable to complete contact request."));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <SharedProfileFrame
      unit={shareUnit}
      testId="shared-profile-page"
      action={
        <Link href={returnHref} className={styles.backLink}>
          <ArrowLeft size={16} aria-hidden="true" />
          {returnLabel}
        </Link>
      }
    >
      <SeekerProfileView
        profile={profile}
        variant="page"
        shareUnit={shareUnit}
        showContactOption={viewerRole === "SEEKER"}
        showLinkageBadge={isMatch}
        contactState={contactState}
        onContactOptionClick={canContact ? () => setIsAsking(true) : undefined}
        actions={
          editHref && (
            <Link href={editHref} className={styles.editActionLink}>
              <Pencil size={14} aria-hidden="true" />
              <span>Edit Profile</span>
            </Link>
          )
        }
        forceNotesOpen={notesAdded > 0}
        expandedFooter={
          alliance && (
            <AllianceActivityPanel
              alliance={alliance}
              unitSlug={shareUnit.unitSlug}
              onChange={setAlliance}
            />
          )
        }
        notesFooter={
          <AllianceNoteComposer
            unitSlug={shareUnit.unitSlug}
            targetProfileId={profile.profileId}
            allianceId={alliance?.allianceId}
            onNoteAdded={(next) => {
              setAlliance(next);
              setNotesAdded((count) => count + 1);
            }}
          />
        }
      />
      <ConfirmModal
        open={isAsking}
        title={contactTexts.title}
        message={contactTexts.question}
        confirmLabel={contactTexts.confirmLabel}
        busy={isBusy}
        errorMessage={error}
        onConfirm={contact}
        onCancel={() => {
          setIsAsking(false);
          setError("");
        }}
        testId="shared-profile-contact-confirm"
      />
    </SharedProfileFrame>
  );
}

interface ShareLinkProfileClientProps {
  profile: CandidateProfileCardDto;
  shareUnit: ShareUnitContext;
  shareToken: string;
  allowNotes: boolean;
  hasSelectedContacts: boolean;
}

/** What someone with a share link sees: only what the sender chose, and no account options. */
export function ShareLinkProfileClient({
  profile,
  shareUnit,
  shareToken,
  allowNotes,
  hasSelectedContacts,
}: ShareLinkProfileClientProps) {
  return (
    <SharedProfileFrame unit={shareUnit} testId="shared-profile-anonymous-page">
      <SeekerProfileView
        profile={profile}
        variant="page"
        showContactOption={hasSelectedContacts}
        defaultContactOpen={hasSelectedContacts}
        defaultDetailsOpen
        showNotesSection={allowNotes}
        expandedFooter={
          <p className={styles.notesNotice} data-testid="anonymous-notes-privacy-notice">
            Notes you submit here are shared privately with the person who shared this link. Existing
            notes are private.
          </p>
        }
        notesFooter={
          allowNotes && (
            <AnonymousNoteComposer
              unitSlug={shareUnit.unitSlug}
              targetProfileId={profile.profileId}
              shareToken={shareToken}
            />
          )
        }
      />
    </SharedProfileFrame>
  );
}

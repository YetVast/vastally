"use client";

import { useState } from "react";
import Link from "next/link";
import { Pencil, Plus, Star, UserPlus } from "lucide-react";
import { AddProfileLink } from "@/components/add-profile/AddProfileLink";
import { AllianceActivityPanel } from "./AllianceActivityPanel";
import { SeekerProfileView } from "./SeekerProfileView";
import { ProfileViewModal } from "./ProfileViewModal";
import { EmptyState } from "@/components/ui/EmptyState";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { useNotification } from "@/components/ui/NotificationToast";
import { Spinner } from "@/components/ui/Spinner";
import { apiJson } from "@/lib/client/api";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { AllianceViewerDto, CandidateProfileCardDto } from "@/types/alliance";
import styles from "./MyProfilesClient.module.css";

interface MyProfilesClientProps {
  unitSlug: string;
  unitDisplayName: string;
  initialProfiles: CandidateProfileCardDto[];
  initialPrimaryProfileId: string | null;
  /** Notes from visitors who opened a share link, by profile. */
  initialVisitorNotes?: Record<string, AllianceViewerDto>;
}

export function MyProfilesClient({
  unitSlug,
  unitDisplayName,
  initialProfiles,
  initialPrimaryProfileId,
  initialVisitorNotes = {},
}: MyProfilesClientProps) {
  const paths = unitPaths(unitSlug);
  const { notify } = useNotification();
  const { runWithLoading } = useLoadingOverlay();
  const [profiles, setProfiles] = useState<CandidateProfileCardDto[]>(initialProfiles);
  const [primaryProfileId, setPrimaryProfileId] = useState<string | null>(
    initialPrimaryProfileId
  );
  const [visitorNotes, setVisitorNotes] = useState(initialVisitorNotes);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [selectedProfile, setSelectedProfile] = useState<CandidateProfileCardDto | null>(null);

  const handleSetPrimary = async (profileId: string) => {
    if (updatingId || profileId === primaryProfileId) return;
    setUpdatingId(profileId);
    try {
      await runWithLoading(
        "Updating primary profile...",
        async () => {
          const data = await apiJson<{ primaryProfileId: string }>(
            `${paths.api}/seeker/primary-profile`,
            {
              method: "PATCH",
              body: { profileId },
              errorMessage: "Unable to update primary profile.",
            }
          );

          const nextPrimaryId = data.primaryProfileId;
          setPrimaryProfileId(nextPrimaryId);
          setProfiles((prev) =>
            prev.map((p) => ({
              ...p,
              isPrimary: p.profileId === nextPrimaryId,
            }))
          );
          const chosen = profiles.find((p) => p.profileId === nextPrimaryId);
          notify({
            type: "success",
            message: chosen
              ? `Matches are now chosen for ${chosen.fullName}.`
              : "Primary profile updated.",
          });
        },
        {
          errorTitle: "Unable to Update Primary Profile",
          key: `primary-${profileId}`,
        }
      );
    } catch {
      // The window with the reason is already open.
    } finally {
      setUpdatingId(null);
    }
  };

  const activePrimary = profiles.find((p) => p.profileId === primaryProfileId) ?? null;
  const shareUnit = { unitSlug, unitDisplayName };
  const selectedNotes = selectedProfile && visitorNotes[selectedProfile.profileId];

  return (
    <div className={styles.container}>
      <h1 className="vmvReadAloud">My Profile</h1>
      {activePrimary && profiles.length > 1 && (
        <p className={styles.contextNote} data-testid="primary-matching-context">
          <Star size={17} fill="currentColor" aria-hidden="true" />
          <span>
            Matches are chosen for <strong>{activePrimary.fullName}</strong> (
            {activePrimary.candidateIdentity}). To see matches for somebody else, press{" "}
            <strong>Set as Primary</strong> on that profile.
          </span>
        </p>
      )}

      {profiles.length === 0 ? (
        <EmptyState
          icon={UserPlus}
          title="No profiles added yet"
          actions={
            <AddProfileLink unitSlug={unitSlug} className={styles.primaryLink}>
              <Plus size={16} aria-hidden="true" />
              Add Profile
            </AddProfileLink>
          }
        >
          Add the profile of a Bride or a Groom to start exploring matches in {unitDisplayName}.
        </EmptyState>
      ) : (
        <div className={styles.profilesList}>
          {profiles.map((profile) => {
            const isPrimary = profile.profileId === primaryProfileId;
            const isUpdatingThis = updatingId === profile.profileId;
            const isEligible = profile.status !== "IGNORED";

            return (
              <SeekerProfileView
                key={profile.profileId}
                profile={profile}
                isPrimary={isPrimary}
                showProfileTypeBadge={true}
                showStatusBadge
                shareUnit={shareUnit}
                onNameClick={(p) => setSelectedProfile(p)}
                actions={
                  <>
                    <Link
                      href={unitPaths(unitSlug).editBioData(profile.profileId)}
                      className={styles.actionBtnPrimary}
                      data-main
                    >
                      <Pencil size={14} aria-hidden="true" />
                      Edit Bio-Data
                    </Link>

                    {isPrimary ? (
                      <span
                        className={styles.stateNote}
                        data-testid={`is-primary-pill-${profile.profileId}`}
                      >
                        <Star size={14} fill="currentColor" aria-hidden="true" />
                        Primary Profile
                      </span>
                    ) : isEligible ? (
                      <button
                        type="button"
                        className={styles.actionBtnQuiet}
                        disabled={Boolean(updatingId)}
                        onClick={() => handleSetPrimary(profile.profileId)}
                        data-testid={`set-primary-btn-${profile.profileId}`}
                      >
                        {isUpdatingThis ? (
                          <Spinner size={14} />
                        ) : (
                          <Star size={14} aria-hidden="true" />
                        )}
                        {isUpdatingThis ? "Updating..." : "Set as Primary"}
                      </button>
                    ) : (
                      <span className={styles.stateNote}>Deactivated</span>
                    )}
                  </>
                }
              />
            );
          })}
          <AddProfileLink unitSlug={unitSlug} className={styles.addTile}>
            <span className={styles.addTileIcon} aria-hidden="true">
              <Plus size={26} />
            </span>
            Add another profile
          </AddProfileLink>
        </div>
      )}

      <ProfileViewModal
        profile={selectedProfile}
        viewerRole="SEEKER"
        showContactOption={true}
        showNotesSection={Boolean(selectedNotes)}
        expandedFooter={
          selectedNotes && (
            <AllianceActivityPanel
              alliance={selectedNotes}
              unitSlug={unitSlug}
              onChange={(next) =>
                setVisitorNotes({ ...visitorNotes, [selectedProfile.profileId]: next })
              }
            />
          )
        }
        showStatusBadge={true}
        showLinkageBadge={false}
        shareUnit={shareUnit}
        onClose={() => setSelectedProfile(null)}
        actions={
          selectedProfile ? (
            <Link
              href={paths.editBioData(selectedProfile.profileId)}
              className={styles.actionBtnPrimary}
              data-main
            >
              <Pencil size={14} aria-hidden="true" />
              Edit Bio-Data
            </Link>
          ) : undefined
        }
      />
    </div>
  );
}

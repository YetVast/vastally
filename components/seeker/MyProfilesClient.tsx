"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Star,
} from "lucide-react";
import { AddProfileModal } from "@/components/add-profile/AddProfileModal";
import { SeekerProfileView } from "./SeekerProfileView";
import { ProfileViewModal } from "./ProfileViewModal";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { describeBirthFilter } from "@/lib/seeker/match-filters";
import type {
  BirthYearMonthFilter,
  CandidateProfileCardDto,
} from "@/types/alliance";
import styles from "./MyProfilesClient.module.css";

interface MyProfilesClientProps {
  unitSlug?: string;
  unitDisplayName: string;
  apiBasePath: string;
  addProfileHref: string;
  editBioDataPrefix: string;
  matchesHref: string;
  initialProfiles: CandidateProfileCardDto[];
  initialPrimaryProfileId: string | null;
  initialDefaultFilter: BirthYearMonthFilter | null;
  primaryCsrfToken: string;
}

export function MyProfilesClient({
  unitSlug,
  unitDisplayName,
  apiBasePath,
  addProfileHref,
  editBioDataPrefix,
  initialProfiles,
  initialPrimaryProfileId,
  initialDefaultFilter,
  primaryCsrfToken,
}: MyProfilesClientProps) {
  const { runWithLoading } = useLoadingOverlay();
  const [profiles, setProfiles] = useState<CandidateProfileCardDto[]>(initialProfiles);
  const [primaryProfileId, setPrimaryProfileId] = useState<string | null>(
    initialPrimaryProfileId
  );
  const [defaultFilter, setDefaultFilter] = useState<BirthYearMonthFilter | null>(
    initialDefaultFilter
  );
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [selectedProfile, setSelectedProfile] = useState<CandidateProfileCardDto | null>(null);
  const [addProfileModalOpen, setAddProfileModalOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const handleSetPrimary = async (profileId: string) => {
    if (updatingId || profileId === primaryProfileId) return;
    setUpdatingId(profileId);
    setStatusMessage("");
    setErrorMessage("");
    try {
      await runWithLoading(
        "Updating primary profile...",
        async () => {
          const res = await fetch(`${apiBasePath}/seeker/primary-profile`, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              "x-csrf-token": primaryCsrfToken,
            },
            body: JSON.stringify({
              profileId,
              csrfToken: primaryCsrfToken,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data?.error || "Unable to update primary profile.");
          }

          const nextPrimaryId = data.primaryProfileId as string;
          setPrimaryProfileId(nextPrimaryId);
          setDefaultFilter(data.defaultFilter ?? null);
          setProfiles((prev) =>
            prev.map((p) => ({
              ...p,
              isPrimary: p.profileId === nextPrimaryId,
            }))
          );
          const chosen = profiles.find((p) => p.profileId === nextPrimaryId);
          setStatusMessage(
            chosen
              ? `${chosen.fullName} is now your Primary profile. Your default matching context has been updated.`
              : "Primary profile updated. Your default matching context has been updated."
          );
        },
        {
          errorTitle: "Unable to Update Primary Profile",
          key: `primary-${profileId}`,
        }
      );
    } catch (err) {
      setErrorMessage((err as Error).message || "Unable to update primary profile.");
    } finally {
      setUpdatingId(null);
    }
  };

  const activePrimary = profiles.find((p) => p.profileId === primaryProfileId) ?? null;
  const resolvedUnitSlug =
    unitSlug?.trim().toLowerCase() ||
    (() => {
      const m = apiBasePath.match(/\/api\/units\/([^/]+)/i);
      return m?.[1] ? decodeURIComponent(m[1]).toLowerCase() : "vastalliance";
    })();
  const shareUnit = { unitSlug: resolvedUnitSlug, unitDisplayName };

  return (
    <div className={styles.container}>
      {activePrimary && (
        <div className={styles.contextNote} data-testid="primary-matching-context">
          <strong>Default Matching Context:</strong>{" "}
          {activePrimary.fullName} ({activePrimary.candidateIdentity})
          {defaultFilter ? ` · Default filter: ${describeBirthFilter(defaultFilter)}` : ""}
        </div>
      )}

      {statusMessage && (
        <div className={`${styles.banner} ${styles.bannerSuccess}`} role="status">
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className={`${styles.banner} ${styles.bannerError}`} role="alert">
          <AlertCircle size={17} aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {profiles.length === 0 ? (
        <div className={styles.emptyCard}>
          <Sparkles size={32} color="var(--primary)" aria-hidden="true" />
          <h2 className={styles.emptyTitle}>No profiles added yet</h2>
          <p style={{ margin: 0, maxWidth: "440px" }}>
            Create a Bride or Groom profile under your account to start exploring matches in{" "}
            {unitDisplayName}.
          </p>
          <Link
            href={addProfileHref}
            className={styles.primaryLink}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              setAddProfileModalOpen(true);
            }}
          >
            <Plus size={16} aria-hidden="true" />
            Add Profile
          </Link>
        </div>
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
                shareUnit={shareUnit}
                onNameClick={(p) => setSelectedProfile(p)}
                actions={
                  <>
                    <Link
                      href={`${editBioDataPrefix}/${encodeURIComponent(profile.profileId)}`}
                      className={styles.actionBtnPrimary}
                    >
                      <Pencil size={14} aria-hidden="true" />
                      Edit Bio-Data
                    </Link>

                    {isPrimary ? (
                      <span
                        className={styles.primaryStatusPill}
                        data-testid={`is-primary-pill-${profile.profileId}`}
                      >
                        <Star size={14} aria-hidden="true" />
                        Primary Profile
                      </span>
                    ) : isEligible ? (
                      <button
                        type="button"
                        className={styles.actionBtnSecondary}
                        disabled={Boolean(updatingId)}
                        onClick={() => handleSetPrimary(profile.profileId)}
                        data-testid={`set-primary-btn-${profile.profileId}`}
                      >
                        {isUpdatingThis ? (
                          <Loader2 size={14} aria-hidden="true" />
                        ) : (
                          <Star size={14} aria-hidden="true" />
                        )}
                        {isUpdatingThis ? "Updating..." : "Set as Primary"}
                      </button>
                    ) : (
                      <span style={{ fontSize: "0.82rem", color: "var(--muted-foreground)" }}>
                        Deactivated
                      </span>
                    )}
                  </>
                }
              />
            );
          })}
        </div>
      )}

      <ProfileViewModal
        profile={selectedProfile}
        viewerRole="SEEKER"
        showContactOption={true}
        showNotesSection={false}
        showStatusBadge={true}
        showLinkageBadge={false}
        shareUnit={shareUnit}
        onClose={() => setSelectedProfile(null)}
        actions={
          selectedProfile ? (
            <Link
              href={`${editBioDataPrefix}/${encodeURIComponent(selectedProfile.profileId)}`}
              className={styles.actionBtnPrimary}
            >
              <Pencil size={14} aria-hidden="true" />
              Edit Bio-Data
            </Link>
          ) : undefined
        }
      />

      <AddProfileModal
        open={addProfileModalOpen}
        onClose={() => setAddProfileModalOpen(false)}
        apiBasePath={apiBasePath}
        unitBasePath={unitSlug ? `/${encodeURIComponent(unitSlug)}` : ""}
        addProfileHref={addProfileHref}
      />
    </div>
  );
}

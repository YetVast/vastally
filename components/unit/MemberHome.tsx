import { Suspense } from "react";
import Link from "next/link";
import {
  Bookmark,
  Camera,
  Heart,
  HeartHandshake,
  Pencil,
  PhoneCall,
  Plus,
  Star,
  UserPlus,
} from "lucide-react";
import { AddProfileLink } from "@/components/add-profile/AddProfileLink";
import { MatchArt } from "@/components/home/MatchArt";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorBanner } from "@/components/ui/NoticeCard";
import { formatProfileStatusLabel } from "@/lib/seeker/status";
import type { UnitPaths } from "@/lib/vmv/unit-paths";
import type { CandidateProfileCardDto, MatchTabCountsDto } from "@/types/alliance";
import type { ProfileRecord } from "@/types/profile";
import styles from "./MemberHome.module.css";

const SHORTCUTS = [
  { tab: "open", Icon: Heart, title: "Matches", text: "See who fits" },
  { tab: "received", Icon: HeartHandshake, title: "Interests received", text: "Families who like you" },
  { tab: "contacted", Icon: PhoneCall, title: "Contacted", text: "You reached out" },
  { tab: "saved", Icon: Bookmark, title: "Saved", text: "Kept for later" },
] as const;

/** The ways into Matches. The numbers follow when they are known. */
function Shortcuts({ paths, counts }: { paths: UnitPaths; counts: MatchTabCountsDto | null }) {
  return (
    <nav className={styles.shortcuts} aria-label="Your matches">
      {SHORTCUTS.map(({ tab, Icon, title, text }) => (
        <Link
          key={tab}
          href={`${paths.matches}?tab=${tab}`}
          className={`${styles.shortcut} ${
            tab === "received" && counts?.received ? styles.shortcutNew : ""
          }`}
        >
          <span className={styles.shortcutIcon} aria-hidden="true">
            <Icon size={20} />
          </span>
          {counts && <strong className={styles.count}>{counts[tab]}</strong>}
          <span className={styles.shortcutTitle}>{title}</span>
          <span className={styles.shortcutText}>{text}</span>
        </Link>
      ))}
    </nav>
  );
}

async function CountedShortcuts({
  paths,
  counts,
}: {
  paths: UnitPaths;
  counts: Promise<MatchTabCountsDto | null>;
}) {
  return <Shortcuts paths={paths} counts={await counts} />;
}

function OwnProfile({ profile, paths }: { profile: CandidateProfileCardDto; paths: UnitPaths }) {
  const { profileId, fullName, photos } = profile;
  const editHref = paths.editBioData(profileId);
  return (
    <li className={styles.profile}>
      <DefaultProfileImage
        profileType={profile.profileType}
        src={photos[0]?.previewUrl ?? null}
        subjectName={fullName}
        className={styles.picture}
      />
      <div className={styles.profileText}>
        <strong>{fullName}</strong>
        <span>
          {[profile.candidateIdentity, profile.birthYearMonthDisplay].filter(Boolean).join(" · ")}
        </span>
        <span className={styles.chips}>
          {profile.isPrimary && (
            <span className={styles.primaryChip}>
              <Star size={11} fill="currentColor" aria-hidden="true" />
              Primary
            </span>
          )}
          <span className={styles.chip} data-status={profile.status}>
            {formatProfileStatusLabel(profile.status)}
          </span>
          {photos.length === 0 && (
            <Link href={editHref} className={styles.photoHint}>
              <Camera size={13} aria-hidden="true" />
              Add a photo
            </Link>
          )}
        </span>
      </div>
      <Link href={editHref} className={styles.edit} aria-label={`Edit bio-data of ${fullName}`}>
        <Pencil size={15} aria-hidden="true" />
        Edit
      </Link>
    </li>
  );
}

interface MemberHomeProps {
  unit: { slug: string; displayName: string; tagline?: string | null };
  paths: UnitPaths;
  memberName: string | null;
  profiles: CandidateProfileCardDto[];
  /** An entry that the bureau keeps in its older list. */
  directoryProfile: ProfileRecord | null;
  /** `null` when they could not be counted. */
  counts: Promise<MatchTabCountsDto | null>;
  errorMessage?: string;
}

/** Where members start: what is new for them, and the profiles they look after. */
export function MemberHome({
  unit,
  paths,
  memberName,
  profiles,
  directoryProfile,
  counts,
  errorMessage,
}: MemberHomeProps) {
  const firstName = memberName?.trim().split(/\s+/)[0];
  const hasProfiles = profiles.length > 0 || directoryProfile !== null;
  return (
    <div className={styles.home}>
      <ErrorBanner message={errorMessage} />

      <section className={styles.welcome}>
        <div className={styles.welcomeText}>
          <p className={styles.greeting}>{firstName ? `Namaste, ${firstName}` : "Namaste"}</p>
          <h1>Welcome to {unit.displayName}</h1>
          <p className={styles.tagline}>
            {unit.tagline || "Look after your bio-data here, and meet the profiles that fit."}
          </p>
          <div className={styles.actions}>
            {/* Without a profile there is nothing to match yet. */}
            {hasProfiles && (
              <Link href={`${paths.matches}?tab=open`} className={styles.mainAction}>
                <Heart size={17} aria-hidden="true" />
                See matches
              </Link>
            )}
            <AddProfileLink
              unitSlug={unit.slug}
              className={hasProfiles ? styles.action : styles.mainAction}
            >
              <Plus size={17} aria-hidden="true" />
              Add Profile
            </AddProfileLink>
          </div>
        </div>
        <div className={styles.art}>
          <MatchArt />
        </div>
      </section>

      <Suspense fallback={<Shortcuts paths={paths} counts={null} />}>
        <CountedShortcuts paths={paths} counts={counts} />
      </Suspense>

      {hasProfiles ? (
        <section className={styles.profiles} aria-labelledby="own-profiles-title">
          <div className={styles.profilesHeader}>
            <h2 id="own-profiles-title">Your profiles</h2>
            <Link href={paths.myProfile}>Open My Profile</Link>
          </div>
          <ul>
            {profiles.map((profile) => (
              <OwnProfile key={profile.profileId} profile={profile} paths={paths} />
            ))}
            {directoryProfile && (
              <li className={styles.profile}>
                <div className={styles.profileText}>
                  <strong>{directoryProfile.name}</strong>
                  <span>In the directory of the bureau</span>
                  <span className={styles.chips}>
                    <span className={styles.chip} data-status={directoryProfile.status}>
                      {formatProfileStatusLabel(directoryProfile.status)}
                    </span>
                  </span>
                </div>
              </li>
            )}
          </ul>
        </section>
      ) : (
        <EmptyState
          icon={UserPlus}
          title="Add your first profile"
          actions={
            <AddProfileLink unitSlug={unit.slug} className={styles.mainAction}>
              <Plus size={17} aria-hidden="true" />
              Add Profile
            </AddProfileLink>
          }
        >
          Add the bio-data of the Bride or the Groom you are looking for a match for. You can paste
          it, upload it, or type it in.
        </EmptyState>
      )}
    </div>
  );
}

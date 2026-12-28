import Link from "next/link";
import { redirect } from "next/navigation";
import { FileQuestion, Heart, Plus, Settings } from "lucide-react";
import { AddProfileLink } from "@/components/add-profile/AddProfileLink";
import { AddProfilePageClient } from "@/components/add-profile/AddProfilePageClient";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { EditSeekerBiodataClient } from "@/components/biodata/EditSeekerBiodataClient";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { MyProfilesClient } from "@/components/seeker/MyProfilesClient";
import { SeekerSettingsClient } from "@/components/seeker/SeekerSettingsClient";
import { ErrorBanner, NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { errorStatus } from "@/lib/errors";
import { MATCH_TABS } from "@/lib/seeker/match-tabs";
import { getProfileTerminology } from "@/lib/seeker/terminology";
import { renderUnitAdminDashboard } from "@/lib/vmv/unit-admin-pages";
import {
  openUnitPage,
  renderSeekerErrorCard,
  renderSignInCard,
  type UnitPage,
} from "@/lib/vmv/unit-page-shell";
import { getPublicUnitConfig } from "@/lib/vmv/unit-config";
import { unitPaths } from "@/lib/vmv/unit-paths";
import { listMatches } from "@/services/matches.service";
import { getOwnProfileCards } from "@/services/own-profiles.service";
import { sanitizeSeekerForClient } from "@/services/profile-ingestion.service";
import { profileService } from "@/services/profile.service";
import { seekerService } from "@/services/seeker.service";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import { vmvSeekerService } from "@/services/vmv-seeker.service";
import type { ServerAuthorizationContext } from "@/types/user";
import styles from "@/components/unit/UnitPages.module.css";

export async function renderUnitHomePage(options: {
  unitSlug: string;
  authError?: string;
  seekerError?: string;
}) {
  const page = await openUnitPage({
    unitSlug: options.unitSlug,
    path: (paths) => paths.home,
    seekerError: options.seekerError,
    signedOut: ({ unit, paths }) => (
      <>
        <ErrorBanner message={options.authError} />
        {renderSignInCard(
          `Welcome to ${unit.displayName}`,
          unit.theme.tagline ||
            `Connect with ${unit.displayName} on Vivaha Maha Vedika (VastMatchesVerse) using your verified Yet Vast identity.`,
          paths.enter(),
          <NoticeLink href={`${paths.matches}?tab=open`} variant="secondary">
            Matches
          </NoticeLink>
        )}
      </>
    ),
  });
  if (!page.ok) return page.node;

  const { unit, ctx } = page;
  if (page.isAdmin) {
    return renderUnitAdminDashboard({
      ctx,
      unit,
      authError: options.authError,
      switcherHref: (other) => unitPaths(other.slug).home,
    });
  }
  return renderMemberHome({ ...page, authError: options.authError });
}

async function renderMemberHome({
  unit,
  paths,
  ctx,
  authError,
}: UnitPage & { ctx: ServerAuthorizationContext; authError?: string }) {
  const [directoryProfile, ownSeekers] = await Promise.all([
    profileService.getOwnProfile(ctx.user, unit),
    seekerService.listOwnSeekers(ctx.user, unit),
  ]);

  return (
    <div className={styles.home}>
      <ErrorBanner message={authError} />

      <section className={styles.welcome}>
        <div>
          <h1>Welcome to {unit.displayName}</h1>
          <p>
            {unit.theme.tagline ||
              `Manage Bride and Groom bio-data profiles and explore verified matches in ${unit.displayName}.`}
          </p>
        </div>
        <div className={styles.actions}>
          <AddProfileLink unitSlug={unit.slug} className={styles.primaryAction}>
            <Plus size={16} aria-hidden="true" />
            Add Profile
          </AddProfileLink>
          <Link href={`${paths.matches}?tab=open`} className={styles.action}>
            <Heart size={16} aria-hidden="true" />
            Matches
          </Link>
          <Link href={paths.settings} className={styles.action}>
            <Settings size={16} aria-hidden="true" />
            Settings
          </Link>
        </div>
      </section>

      {directoryProfile && (
        <section className={`${styles.panel} ${styles.row}`}>
          <div>
            <div className={styles.panelTitle}>Directory Profile: {directoryProfile.name}</div>
            <div className={styles.muted}>
              <code>{directoryProfile.profileId}</code> · Status: {directoryProfile.status}
            </div>
          </div>
          {unit.features.publicFeedEnabled !== false && (
            <Link href={paths.feed} className={styles.textLink}>
              View Directory →
            </Link>
          )}
        </section>
      )}

      {ownSeekers.length > 0 && (
        <section className={styles.panel}>
          <div className={styles.panelTitle}>
            {ownSeekers.length === 1
              ? getProfileTerminology(ownSeekers[0].profileType).yourProfilesHeading(
                  1,
                  unit.displayName
                )
              : `Your Bride/Groom Bio-Data Profiles in ${unit.displayName}`}
          </div>
          {ownSeekers.map((seeker) => (
            <div key={seeker.seekerUniqueId} className={styles.row}>
              <div>
                <strong>{seeker.fullName}</strong> (
                {getProfileTerminology(seeker.profileType).subjectLabel}) ·{" "}
                <code>{seeker.seekerUniqueId}</code>
              </div>
              <Link
                href={paths.editBioData(seeker.seekerUniqueId)}
                className={styles.primaryAction}
              >
                Edit Bio-Data →
              </Link>
            </div>
          ))}
        </section>
      )}

      {ownSeekers.length === 0 && !directoryProfile && (
        <section className={`${styles.panel} ${styles.row}`}>
          <span className={styles.muted}>
            No Bride or Groom bio-data profile created in {unit.displayName} yet. Use{" "}
            <strong>Add Profile</strong> to create one.
          </span>
          <Link href={paths.addProfile} className={styles.textLink}>
            Go to Add Profile →
          </Link>
        </section>
      )}
    </div>
  );
}

export async function renderUnitAddProfilePage(options: {
  unitSlug: string;
  mode?: string | null;
  method?: string | null;
}) {
  // Coming back from the join step must not turn a private profile into a public one.
  const query = new URLSearchParams();
  if (options.mode) query.set("mode", options.mode);
  if (options.method) query.set("method", options.method);
  const page = await openUnitPage({
    unitSlug: options.unitSlug,
    path: (paths) => (query.size > 0 ? `${paths.addProfile}?${query}` : paths.addProfile),
    signedOut: ({ paths }) =>
      redirect(`${paths.home}?auth_error=Please+sign+in+to+add+a+profile.`),
  });
  if (!page.ok) return page.node;

  const { unit, paths, ctx } = page;
  if (unit.features.addProfileEnabled === false && !page.isAdmin) {
    return (
      <NoticeCard
        title="Add Profile Disabled"
        actions={<NoticeLink href={paths.home}>← Return to {unit.displayName}</NoticeLink>}
      >
        Self-service profile creation is currently disabled for {unit.displayName}.
      </NoticeCard>
    );
  }

  const config = await getPublicUnitConfig(unit);
  return (
    <AddProfilePageClient
      currentUser={ctx.user}
      initialBrideImageUrl={config.brideSelectionImageUrl}
      initialGroomImageUrl={config.groomSelectionImageUrl}
      initialAdminContactPhone={config.adminContactPhone}
      unitSlug={unit.slug}
      isPrivateMode={options.mode?.trim().toLowerCase() === "private"}
      initialMethod={options.method ?? null}
    />
  );
}

export async function renderUnitEditBioDataPage(options: {
  unitSlug: string;
  seekerUniqueId: string;
  from?: string | null;
}) {
  const page = await openUnitPage({
    unitSlug: options.unitSlug,
    path: (paths) => paths.editBioData(options.seekerUniqueId),
    signedOut: ({ paths }) =>
      redirect(`${paths.home}?auth_error=Please+sign+in+to+edit+bio-data.`),
  });
  if (!page.ok) return page.node;

  const { unit, paths, ctx } = page;
  try {
    const seeker = await seekerService.getSeekerForEdit(options.seekerUniqueId, ctx.user, unit);
    return (
      <EditSeekerBiodataClient
        initialSeeker={sanitizeSeekerForClient(seeker)}
        currentUser={ctx.user}
        unitSlug={unit.slug}
        returnSource={options.from ?? null}
      />
    );
  } catch (error) {
    if (errorStatus(error) === 404) {
      return (
        <NoticeCard
          title="404 — Seeker Profile Not Found"
          icon={<FileQuestion size={28} />}
          actions={<NoticeLink href={paths.home}>← Return Home</NoticeLink>}
        >
          No seeker profile matching ID <code>{options.seekerUniqueId}</code> was found in{" "}
          <strong>{unit.displayName}</strong>.
        </NoticeCard>
      );
    }
    if (errorStatus(error) >= 500) throw error;
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel={paths.editBioData(options.seekerUniqueId)}
        requiredRoleLabel={`the linked Seeker owner or an authorized UnitAdmin for ${unit.displayName}`}
        returnHref={paths.home}
      />
    );
  }
}

export async function renderUnitMyProfilePage(options: { unitSlug: string }) {
  const page = await openUnitPage({
    unitSlug: options.unitSlug,
    path: (paths) => paths.myProfile,
    signedOut: ({ unit, paths }, currentPath) =>
      renderSignInCard(
        `Sign in to view My Profile — ${unit.displayName}`,
        `Sign in through Yet Vast Auth to manage your candidate profiles in ${unit.displayName}.`,
        paths.enter(currentPath)
      ),
  });
  if (!page.ok) return page.node;
  if (page.isAdmin) return renderUnitHomePage({ unitSlug: options.unitSlug });

  const { unit, ctx } = page;
  const own = await getOwnProfileCards(ctx, unit);
  return (
    <MyProfilesClient
      unitSlug={unit.slug}
      unitDisplayName={unit.displayName}
      initialProfiles={own.profiles}
      initialPrimaryProfileId={own.primaryProfileId}
      initialDefaultFilter={own.defaultFilter}
      initialVisitorNotes={own.visitorNotes}
    />
  );
}

export async function renderUnitMatchesPage(options: { unitSlug: string; tab?: string | null }) {
  const requestedTab = options.tab?.trim().toLowerCase();
  const tab = MATCH_TABS.find((candidate) => candidate === requestedTab) ?? "open";
  const page = await openUnitPage({
    unitSlug: options.unitSlug,
    path: (paths) => `${paths.matches}?tab=${tab}`,
    signedOut: ({ unit, paths }, currentPath) =>
      renderSignInCard(
        `Sign in to explore Matches — ${unit.displayName}`,
        `Sign in through Yet Vast Auth to explore matches and alliances in ${unit.displayName}.`,
        paths.enter(currentPath)
      ),
  });
  if (!page.ok) return page.node;

  const { unit, ctx } = page;
  const initialData = await listMatches(ctx, unit, {
    tab,
    filter: { mode: "default" },
  });
  return (
    <MatchesClient
      unitSlug={unit.slug}
      unitDisplayName={unit.displayName}
      initialData={initialData}
    />
  );
}

export async function renderUnitSettingsPage(options: { unitSlug: string }) {
  const page = await openUnitPage({
    unitSlug: options.unitSlug,
    path: (paths) => paths.settings,
    signedOut: ({ unit, paths }, currentPath) =>
      renderSignInCard(
        `Sign in to manage settings — ${unit.displayName}`,
        `Sign in through Yet Vast Auth to view your ${unit.displayName} Seeker settings.`,
        paths.enter(currentPath)
      ),
  });
  if (!page.ok) return page.node;

  const { unit, paths, ctx, seeker } = page;
  if (page.isAdmin) {
    return (
      <div className={styles.editorPage}>
        <UnitEditorForm
          mode="edit"
          actorRole={ctx.platformRole === "VMV_ADMIN" ? "VMV_ADMIN" : "UNIT_ADMIN"}
          submitApiUrl={`/api/unitadmin/units/${encodeURIComponent(unit.unitId)}`}
          backHref={paths.home}
          backLabel="Back to Unit Dashboard"
          initialUnit={unit}
        />
      </div>
    );
  }
  if (!seeker) return renderSeekerErrorCard("SEEKER_REGISTRATION_REQUIRED", paths.enter());

  const activeUnits = await vmvPlatformService.listPublicActiveUnits().catch(() => []);
  return (
    <SeekerSettingsClient
      unitDisplayName={unit.displayName}
      unitSlug={unit.slug}
      seeker={vmvSeekerService.toSelfDto(seeker)}
      otherActiveUnits={activeUnits
        .filter((other) => other.unitId !== unit.unitId)
        .map(({ unitId, slug, displayName }) => ({ unitId, slug, displayName }))}
    />
  );
}

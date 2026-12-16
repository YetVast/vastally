import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  AlertCircle,
  FileQuestion,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { AddProfileForm } from "@/components/add-profile/AddProfileForm";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { ModuleTestDataWorkbench } from "@/components/admin/ModuleTestDataWorkbench";
import { TestEnvironmentBlockedCard } from "@/components/admin/TestEnvironmentBlockedCard";
import { EditSeekerBiodataClient } from "@/components/biodata/EditSeekerBiodataClient";
import { ProfileWorkflowContainer } from "@/components/profile/ProfileWorkflowContainer";
import { SeekerOnboarding } from "@/components/seeker/SeekerOnboarding";
import { AdminSettingsForm } from "@/app/admin/settings/AdminSettingsForm";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { issueCsrfToken } from "@/lib/auth/csrf";
import { assertUnitAdminAccess } from "@/lib/auth/rbac";
import {
  checkGitHubConnectionStatus,
  syncConnectedGitHubGrant,
} from "@/lib/github/github-storage-auth";
import {
  inspectTestDataEnvironment,
  isTestDataEnvironmentAllowed,
} from "@/lib/test-data/environment";
import {
  DASHBOARD_TEST_DATA_MODULES,
  TestDataModuleId,
} from "@/lib/test-data/modules";
import { resolveUnitBySlug } from "@/lib/vmv/unit-resolver";
import { adminConfigService } from "@/services/admin-config.service";
import { profileService } from "@/services/profile.service";
import { seekerSubmissionService } from "@/services/seeker-submission.service";
import { seekerService } from "@/services/seeker.service";
import { submissionService } from "@/services/submission.service";
import { testSeedService } from "@/services/test-seed.service";
import type { UnitRecord } from "@/types/vmv";

interface UnitPaths {
  isLegacyRoute: boolean;
  unitSlugProp?: string;
  basePath: string;
  apiBasePath: string;
  feedHref: string;
  addProfileHref: string;
  adminDashboardHref: string;
  adminSettingsHref: string;
  adminTestHrefBase: string;
  settingsTestHref: string;
  editBioDataPrefix: string;
}

function buildUnitPaths(unit: UnitRecord, unitSlugParam: string | null): UnitPaths {
  if (!unitSlugParam) {
    return {
      isLegacyRoute: true,
      basePath: "/",
      apiBasePath: "/api",
      feedHref: "/feed",
      addProfileHref: "/addprofile",
      adminDashboardHref: "/adminDahsboard",
      adminSettingsHref: "/admin/settings",
      adminTestHrefBase: "/adminDahsboard/test",
      settingsTestHref: "/admin/settings/test",
      editBioDataPrefix: "/editBioData",
    };
  }
  const base = `/${encodeURIComponent(unit.slug)}`;
  return {
    isLegacyRoute: false,
    unitSlugProp: unit.slug,
    basePath: base,
    apiBasePath: `/api/units/${encodeURIComponent(unit.slug)}`,
    feedHref: `${base}/feed`,
    addProfileHref: `${base}/addprofile`,
    adminDashboardHref: `${base}/admin`,
    adminSettingsHref: `${base}/admin/settings`,
    adminTestHrefBase: `${base}/admin/test`,
    settingsTestHref: `${base}/admin/settings/test`,
    editBioDataPrefix: `${base}/editBioData`,
  };
}

function renderUnitUnavailableCard(unit: UnitRecord) {
  return (
    <div
      style={{
        maxWidth: "560px",
        margin: "4rem auto",
        backgroundColor: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-lg)",
        padding: "2.5rem",
        textAlign: "center",
        boxShadow: "var(--shadow-sm)",
      }}
    >
      <ShieldAlert size={36} color="var(--warning)" style={{ margin: "0 auto 1rem" }} />
      <h1 style={{ fontSize: "1.45rem", fontWeight: 700, margin: "0 0 0.5rem 0" }}>
        Unit Currently {unit.status === "SUSPENDED" ? "Suspended" : "Unavailable"}
      </h1>
      <p style={{ color: "var(--muted-foreground)", lineHeight: 1.6, marginBottom: "1.5rem" }}>
        <strong>{unit.displayName}</strong> is not currently active on VastMatchesVerse (status:{" "}
        <code>{unit.status}</code>). Please contact your UnitAdmin or Yet Vast platform support.
      </p>
      <Link
        href="/"
        style={{
          display: "inline-block",
          padding: "0.65rem 1.25rem",
          backgroundColor: "var(--primary)",
          color: "var(--primary-foreground)",
          borderRadius: "var(--radius-md)",
          fontWeight: 600,
          textDecoration: "none",
        }}
      >
        ← Return to VastMatchesVerse
      </Link>
    </div>
  );
}

function renderSignInCard(title: string, subtitle: string, returnTo: string, extraLink?: { href: string; label: string }) {
  return (
    <div
      style={{
        backgroundColor: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-lg)",
        padding: "3rem 2rem",
        textAlign: "center",
        boxShadow: "var(--shadow-sm)",
        maxWidth: "720px",
        margin: "2rem auto",
      }}
    >
      <div
        style={{
          width: "56px",
          height: "56px",
          backgroundColor: "var(--secondary)",
          color: "var(--primary)",
          borderRadius: "50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          margin: "0 auto 1.5rem auto",
        }}
      >
        <Sparkles size={28} />
      </div>

      <h1
        style={{
          fontSize: "2rem",
          fontWeight: 800,
          letterSpacing: "-0.03em",
          margin: "0 0 0.75rem 0",
          color: "var(--foreground)",
        }}
      >
        {title}
      </h1>
      <p
        style={{
          fontSize: "1.02rem",
          color: "var(--muted-foreground)",
          maxWidth: "520px",
          margin: "0 auto 2rem auto",
          lineHeight: 1.6,
        }}
      >
        {subtitle}
      </p>

      <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", flexWrap: "wrap" }}>
        <a
          href={`/api/auth/signin?returnTo=${encodeURIComponent(returnTo)}`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.75rem",
            padding: "0.8rem 1.6rem",
            backgroundColor: "var(--primary)",
            color: "var(--primary-foreground)",
            borderRadius: "var(--radius-md)",
            fontSize: "0.95rem",
            fontWeight: 600,
            textDecoration: "none",
            boxShadow: "var(--shadow-sm)",
          }}
        >
          Sign in with Google via Yet Vast
        </a>
        {extraLink && (
          <Link
            href={extraLink.href}
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "0.8rem 1.4rem",
              backgroundColor: "var(--card)",
              color: "var(--foreground)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
              fontSize: "0.95rem",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            {extraLink.label}
          </Link>
        )}
      </div>
    </div>
  );
}

export async function renderUnitHomePage(options: {
  unitSlug: string | null;
  authError?: string;
}) {
  const resolved = await resolveServerAuthContext(
    options.unitSlug ? { unitSlug: options.unitSlug } : { defaultToLegacyUnit: true }
  );
  if (resolved.unitNotFound || !resolved.unit) {
    notFound();
  }

  const unit = resolved.unit;
  const paths = buildUnitPaths(unit, options.unitSlug);
  const ctx = resolved.context;

  if (unit.status !== "ACTIVE" && ctx?.platformRole !== "VMV_ADMIN") {
    return renderUnitUnavailableCard(unit);
  }

  if (!ctx) {
    return (
      <div style={{ maxWidth: "820px", margin: "0 auto" }}>
        {options.authError && (
          <div
            style={{
              padding: "1rem",
              backgroundColor: "rgba(198, 40, 40, 0.1)",
              border: "1px solid var(--destructive)",
              borderRadius: "var(--radius-md)",
              color: "var(--destructive)",
              marginBottom: "1.25rem",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              fontSize: "0.9rem",
            }}
          >
            <AlertCircle size={18} />
            <span>{options.authError}</span>
          </div>
        )}
        {renderSignInCard(
          `Welcome to ${unit.displayName}`,
          unit.description ||
            `Connect with ${unit.displayName} on VastMatchesVerse using your verified Yet Vast identity.`,
          paths.basePath,
          unit.features.publicFeedEnabled !== false
            ? { href: paths.feedHref, label: "Browse Verified Directory" }
            : undefined
        )}
      </div>
    );
  }

  const [initialProfile, initialSubmissions, seekerSubmission, publicConfig, ownSeekers] =
    await Promise.all([
      profileService.getOwnProfile(ctx.user, unit),
      submissionService.listUserSubmissions(ctx.user, unit),
      seekerSubmissionService.getOwnSubmission(ctx.user, unit),
      adminConfigService.getPublicConfig(unit),
      seekerService.listOwnSeekers(ctx.user, unit),
    ]);

  const isUnitAdminHere = ctx.unitRole === "UNIT_ADMIN";

  return (
    <div style={{ maxWidth: "820px", margin: "0 auto" }}>
      {options.authError && (
        <div
          style={{
            padding: "1rem",
            backgroundColor: "rgba(198, 40, 40, 0.1)",
            border: "1px solid var(--destructive)",
            borderRadius: "var(--radius-md)",
            color: "var(--destructive)",
            marginBottom: "1.25rem",
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            fontSize: "0.9rem",
          }}
        >
          <AlertCircle size={18} />
          <span>{options.authError}</span>
        </div>
      )}

      {isUnitAdminHere && (
        <div
          style={{
            backgroundColor: "var(--secondary)",
            border: "1px solid var(--brand-border)",
            borderRadius: "var(--radius-md)",
            padding: "0.85rem 1.25rem",
            marginBottom: "1.5rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <UserCheck size={18} color="var(--primary)" />
            <span style={{ fontSize: "0.875rem", fontWeight: 600 }}>
              Signed in as UnitAdmin for {unit.displayName} (<strong>{ctx.userId}</strong>)
            </span>
          </div>
          <Link
            href={paths.adminDashboardHref}
            style={{
              fontSize: "0.85rem",
              fontWeight: 600,
              color: "var(--primary)",
              textDecoration: "underline",
            }}
          >
            Go to UnitAdmin Dashboard →
          </Link>
        </div>
      )}

      {ownSeekers.length > 0 && (
        <div
          style={{
            backgroundColor: "var(--card)",
            border: "1px solid var(--brand-border)",
            borderRadius: "var(--radius-md)",
            padding: "1rem 1.25rem",
            marginBottom: "1.5rem",
            display: "flex",
            flexDirection: "column",
            gap: "0.65rem",
          }}
        >
          <div style={{ fontSize: "0.9rem", fontWeight: 700, color: "var(--foreground)" }}>
            Your Seeker Bio-Data Profile{ownSeekers.length > 1 ? "s" : ""} in {unit.displayName}
          </div>
          {ownSeekers.map((s) => (
            <div
              key={s.seekerUniqueId}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "0.6rem",
                fontSize: "0.875rem",
              }}
            >
              <div>
                <strong>{s.fullName}</strong> ({s.candidateIdentity}) ·{" "}
                <code>{s.seekerUniqueId}</code>
              </div>
              <Link
                href={`${paths.editBioDataPrefix}/${encodeURIComponent(s.seekerUniqueId)}`}
                style={{
                  padding: "0.4rem 0.85rem",
                  backgroundColor: "var(--primary)",
                  color: "var(--primary-foreground)",
                  borderRadius: "var(--radius-md)",
                  fontSize: "0.82rem",
                  fontWeight: 600,
                  textDecoration: "none",
                }}
              >
                Edit Bio-Data →
              </Link>
            </div>
          ))}
        </div>
      )}

      {ctx.unitRole === "SEEKER" && !initialProfile ? (
        <SeekerOnboarding
          currentUser={ctx.user}
          existingSubmission={seekerSubmission}
          brideImageUrl={publicConfig.brideSelectionImageUrl}
          groomImageUrl={publicConfig.groomSelectionImageUrl}
          unitDisplayName={unit.displayName}
          apiBasePath={paths.apiBasePath}
        />
      ) : (
        <ProfileWorkflowContainer
          currentUser={ctx.user}
          initialProfile={initialProfile}
          initialSubmissions={initialSubmissions}
          apiBasePath={paths.apiBasePath}
        />
      )}
    </div>
  );
}

export async function renderUnitOnboardingPage(options: { unitSlug: string | null }) {
  const resolved = await resolveServerAuthContext(
    options.unitSlug ? { unitSlug: options.unitSlug } : { defaultToLegacyUnit: true }
  );
  if (resolved.unitNotFound || !resolved.unit) {
    notFound();
  }

  const unit = resolved.unit;
  const paths = buildUnitPaths(unit, options.unitSlug);
  const ctx = resolved.context;

  if (unit.status !== "ACTIVE" && ctx?.platformRole !== "VMV_ADMIN") {
    return renderUnitUnavailableCard(unit);
  }

  if (!ctx) {
    return renderSignInCard(
      `Sign in to continue — ${unit.displayName}`,
      `You must be signed in to access ${unit.displayName} onboarding.`,
      paths.isLegacyRoute ? "/vastalliance" : `${paths.basePath}/onboarding`
    );
  }

  if (ctx.unitRole === "UNIT_ADMIN") {
    return (
      <div
        style={{
          maxWidth: 520,
          margin: "4rem auto",
          padding: "2.5rem",
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-xl)",
          textAlign: "center",
        }}
      >
        <h1 style={{ fontSize: "1.5rem", fontWeight: 700, margin: "0 0 1rem 0" }}>
          UnitAdmin Account
        </h1>
        <p style={{ color: "var(--muted-foreground)", marginBottom: "1.5rem" }}>
          As a UnitAdmin for <strong>{unit.displayName}</strong>, use the UnitAdmin Dashboard to
          review profiles, seekers, and submissions.
        </p>
        <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", flexWrap: "wrap" }}>
          <Link
            href={paths.adminDashboardHref}
            style={{
              display: "inline-block",
              padding: "0.65rem 1.4rem",
              background: "var(--primary)",
              color: "var(--primary-foreground)",
              borderRadius: "var(--radius-md)",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            Go to UnitAdmin Dashboard →
          </Link>
        </div>
      </div>
    );
  }

  const [existingSubmission, publicConfig] = await Promise.all([
    seekerSubmissionService.getOwnSubmission(ctx.user, unit),
    adminConfigService.getPublicConfig(unit),
  ]);

  return (
    <div style={{ maxWidth: "800px", margin: "0 auto" }}>
      <SeekerOnboarding
        currentUser={ctx.user}
        existingSubmission={existingSubmission}
        brideImageUrl={publicConfig.brideSelectionImageUrl}
        groomImageUrl={publicConfig.groomSelectionImageUrl}
        unitDisplayName={unit.displayName}
        apiBasePath={paths.apiBasePath}
      />
    </div>
  );
}

export async function renderUnitAddProfilePage(options: { unitSlug: string | null }) {
  const resolved = await resolveServerAuthContext(
    options.unitSlug ? { unitSlug: options.unitSlug } : { defaultToLegacyUnit: true }
  );
  if (resolved.unitNotFound || !resolved.unit) {
    notFound();
  }

  const unit = resolved.unit;
  const paths = buildUnitPaths(unit, options.unitSlug);
  const ctx = resolved.context;

  if (!ctx) {
    const authRedirectBase = paths.isLegacyRoute ? "/" : paths.basePath;
    redirect(`${authRedirectBase}?auth_error=Please+sign+in+to+add+a+profile.`);
  }

  if (unit.status !== "ACTIVE" && ctx.platformRole !== "VMV_ADMIN") {
    return renderUnitUnavailableCard(unit);
  }

  if (unit.features.addProfileEnabled === false && ctx.unitRole !== "UNIT_ADMIN") {
    return (
      <div
        style={{
          maxWidth: "560px",
          margin: "4rem auto",
          backgroundColor: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-lg)",
          padding: "2.5rem",
          textAlign: "center",
        }}
      >
        <h1 style={{ fontSize: "1.4rem", fontWeight: 700, marginBottom: "0.75rem" }}>
          Add Profile Disabled
        </h1>
        <p style={{ color: "var(--muted-foreground)", marginBottom: "1.25rem" }}>
          Self-service profile creation is currently disabled for {unit.displayName}.
        </p>
        <Link href={paths.basePath} style={{ color: "var(--primary)", fontWeight: 600 }}>
          ← Return to {unit.displayName}
        </Link>
      </div>
    );
  }

  const publicConfig = await adminConfigService.getPublicConfig(unit);

  return (
    <AddProfileForm
      currentUser={ctx.user}
      initialBrideImageUrl={publicConfig.brideSelectionImageUrl}
      initialGroomImageUrl={publicConfig.groomSelectionImageUrl}
      initialAdminContactPhone={publicConfig.adminContactPhone}
      referenceYear={new Date().getFullYear()}
      unitSlug={paths.unitSlugProp}
      apiBasePath={paths.apiBasePath}
      unitBasePath={paths.isLegacyRoute ? "" : paths.basePath}
    />
  );
}

export async function renderUnitEditBioDataPage(options: {
  unitSlug: string | null;
  seekerUniqueId: string;
}) {
  const resolved = await resolveServerAuthContext(
    options.unitSlug ? { unitSlug: options.unitSlug } : { defaultToLegacyUnit: true }
  );
  if (resolved.unitNotFound || !resolved.unit) {
    notFound();
  }

  const unit = resolved.unit;
  const paths = buildUnitPaths(unit, options.unitSlug);
  const ctx = resolved.context;

  if (!ctx) {
    const authRedirectBase = paths.isLegacyRoute ? "/" : paths.basePath;
    redirect(`${authRedirectBase}?auth_error=Please+sign+in+to+edit+bio-data.`);
  }

  if (unit.status !== "ACTIVE" && ctx.platformRole !== "VMV_ADMIN") {
    return renderUnitUnavailableCard(unit);
  }

  try {
    const seeker = await seekerService.getSeekerForEdit(
      options.seekerUniqueId,
      ctx.user,
      unit
    );
    return (
      <EditSeekerBiodataClient
        initialSeeker={seeker}
        currentUser={ctx.user}
        unitSlug={paths.unitSlugProp}
        apiBasePath={paths.apiBasePath}
        dashboardHref={paths.adminDashboardHref}
        homeHref={paths.basePath}
      />
    );
  } catch (err) {
    const status = (err as { status?: number }).status || 500;
    const isAdminHere = ctx.unitRole === "UNIT_ADMIN";
    const backHref = isAdminHere ? paths.adminDashboardHref : paths.basePath;

    if (status === 404) {
      return (
        <div
          style={{
            maxWidth: "580px",
            margin: "4rem auto",
            backgroundColor: "var(--card)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-lg)",
            padding: "2.5rem",
            textAlign: "center",
            boxShadow: "var(--shadow-sm)",
          }}
        >
          <div
            style={{
              width: "56px",
              height: "56px",
              backgroundColor: "var(--secondary)",
              color: "var(--primary)",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 1.25rem auto",
            }}
          >
            <FileQuestion size={28} />
          </div>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 700, margin: "0 0 0.5rem 0" }}>
            404 — Seeker Profile Not Found
          </h1>
          <p
            style={{
              fontSize: "0.95rem",
              color: "var(--muted-foreground)",
              lineHeight: 1.6,
              marginBottom: "1.5rem",
            }}
          >
            No seeker profile matching ID <code>{options.seekerUniqueId}</code> was found in{" "}
            <strong>{unit.displayName}</strong>.
          </p>
          <Link
            href={backHref}
            style={{
              display: "inline-block",
              padding: "0.65rem 1.25rem",
              backgroundColor: "var(--primary)",
              color: "var(--primary-foreground)",
              borderRadius: "var(--radius-md)",
              fontSize: "0.9rem",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            ← Return Home
          </Link>
        </div>
      );
    }

    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel={`${paths.editBioDataPrefix}/${options.seekerUniqueId}`}
        requiredRoleLabel={`the linked Seeker owner or an authorized UnitAdmin for ${unit.displayName}`}
        returnHref={backHref}
        returnLabel="← Return Home"
      />
    );
  }
}

export async function renderUnitAdminDashboardPage(options: { unitSlug: string | null }) {
  const resolved = await resolveServerAuthContext(
    options.unitSlug ? { unitSlug: options.unitSlug } : { defaultToLegacyUnit: true }
  );
  if (resolved.unitNotFound || !resolved.unit) {
    notFound();
  }

  const unit = resolved.unit;
  const paths = buildUnitPaths(unit, options.unitSlug);
  const ctx = resolved.context;

  if (!ctx) {
    const authRedirectBase = paths.isLegacyRoute ? "/" : paths.basePath;
    redirect(`${authRedirectBase}?auth_error=Please+sign+in+to+access+the+UnitAdmin+dashboard.`);
  }

  try {
    assertUnitAdminAccess(ctx, unit);
  } catch {
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel={paths.adminDashboardHref}
        requiredRoleLabel={`authorized UnitAdmins assigned to ${unit.displayName}`}
        returnHref={paths.basePath}
        returnLabel={paths.isLegacyRoute ? "← Return Home" : `← Return to ${unit.displayName}`}
      />
    );
  }

  const stats = await profileService.getAdminStats(ctx.user, false, unit);
  const testDataEnabled = isTestDataEnvironmentAllowed();

  return (
    <AdminDashboard
      currentUser={ctx.user}
      initialStats={stats}
      testDataEnabled={testDataEnabled}
      unitSlug={paths.unitSlugProp}
      unitDisplayName={unit.displayName}
      apiBasePath={paths.apiBasePath}
      unitBasePath={paths.isLegacyRoute ? "" : paths.basePath}
      settingsHref={paths.adminSettingsHref}
      addProfileHref={paths.addProfileHref}
      testHrefBase={paths.adminTestHrefBase}
    />
  );
}

export async function renderUnitAdminSettingsPage(options: {
  unitSlug: string | null;
  github?: string;
  grantId?: string;
  githubError?: string;
}) {
  const resolved = await resolveServerAuthContext(
    options.unitSlug ? { unitSlug: options.unitSlug } : { defaultToLegacyUnit: true }
  );
  if (resolved.unitNotFound || !resolved.unit) {
    notFound();
  }

  const unit = resolved.unit;
  const paths = buildUnitPaths(unit, options.unitSlug);
  const ctx = resolved.context;

  if (!ctx) {
    const authRedirectBase = paths.isLegacyRoute ? "/" : paths.basePath;
    redirect(`${authRedirectBase}?auth_error=Please+sign+in+to+access+UnitAdmin+settings.`);
  }

  try {
    assertUnitAdminAccess(ctx, unit);
  } catch {
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel={paths.adminSettingsHref}
        requiredRoleLabel={`authorized UnitAdmins assigned to ${unit.displayName}`}
        returnHref={paths.basePath}
        returnLabel={paths.isLegacyRoute ? "← Return Home" : `← Return to ${unit.displayName}`}
      />
    );
  }

  let syncError = options.githubError;
  if (options.github === "connected") {
    try {
      await syncConnectedGitHubGrant({
        grantId: options.grantId,
        adminYvUserId: ctx.userId,
        unit,
      });
    } catch (err) {
      syncError = err instanceof Error ? err.message : "Failed to verify GitHub storage grant.";
    }
  }

  const [config, githubStatus] = await Promise.all([
    adminConfigService.getConfig(ctx.user, unit),
    checkGitHubConnectionStatus(undefined, unit),
  ]);
  const testDataEnabled = isTestDataEnvironmentAllowed();

  return (
    <AdminSettingsForm
      initialConfig={config}
      initialGitHubStatus={githubStatus}
      oauthSuccess={options.github === "connected" && !syncError}
      oauthError={syncError}
      testDataEnabled={testDataEnabled}
      unitSlug={paths.unitSlugProp}
      unitDisplayName={unit.displayName}
      apiBasePath={paths.apiBasePath}
      dashboardHref={paths.adminDashboardHref}
      testHref={paths.settingsTestHref}
    />
  );
}

function isDeploymentProduction(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production" ||
    process.env.APP_ENV === "production" ||
    process.env.VASTALLY_ENV === "production"
  );
}

export async function renderUnitAdminTestPage(options: {
  unitSlug: string | null;
  moduleParam?: string;
  fixedSettingsModule?: boolean;
}) {
  if (isDeploymentProduction()) {
    notFound();
  }

  const resolved = await resolveServerAuthContext(
    options.unitSlug ? { unitSlug: options.unitSlug } : { defaultToLegacyUnit: true }
  );
  if (resolved.unitNotFound || !resolved.unit) {
    notFound();
  }

  const unit = resolved.unit;
  const paths = buildUnitPaths(unit, options.unitSlug);
  const ctx = resolved.context;

  if (!ctx) {
    const authRedirectBase = paths.isLegacyRoute ? "/" : paths.basePath;
    redirect(`${authRedirectBase}?auth_error=Please+sign+in+to+access+UnitAdmin+test+data+tools.`);
  }

  const routeLabel = options.fixedSettingsModule ? paths.settingsTestHref : paths.adminTestHrefBase;
  try {
    assertUnitAdminAccess(ctx, unit);
  } catch {
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel={routeLabel}
        requiredRoleLabel={`authorized UnitAdmins assigned to ${unit.displayName}`}
        returnHref={paths.basePath}
        returnLabel="← Return Home"
      />
    );
  }

  const envStatus = inspectTestDataEnvironment();
  if (!envStatus.allowed) {
    return (
      <TestEnvironmentBlockedCard
        reason={
          envStatus.reason ||
          "Test-data actions are blocked because the configured database does not appear to be an isolated test database."
        }
        databaseLabel={envStatus.databaseLabel}
        backHref={options.fixedSettingsModule ? paths.adminSettingsHref : paths.adminDashboardHref}
      />
    );
  }

  if (!options.fixedSettingsModule && options.moduleParam === "settings") {
    redirect(paths.settingsTestHref);
  }

  const moduleId: TestDataModuleId = options.fixedSettingsModule
    ? "settings"
    : DASHBOARD_TEST_DATA_MODULES.includes(options.moduleParam as TestDataModuleId)
      ? (options.moduleParam as TestDataModuleId)
      : "profiles";

  const initialStatus = await testSeedService.getModuleStatus(moduleId, ctx.user, unit);
  const csrfToken = issueCsrfToken(ctx.user, "admin-test-data");

  return (
    <ModuleTestDataWorkbench
      moduleId={moduleId}
      initialStatus={initialStatus}
      csrfToken={csrfToken}
      showDashboardModuleTabs={!options.fixedSettingsModule}
      unitSlug={paths.unitSlugProp}
      unitDisplayName={unit.displayName}
      apiBasePath={paths.apiBasePath}
    />
  );
}

export async function loadActiveUnitLayoutData(unitSlug: string): Promise<{
  unit: UnitRecord | null;
  canBypassSuspended: boolean;
}> {
  const unit = await resolveUnitBySlug(unitSlug);
  if (!unit) {
    return { unit: null, canBypassSuspended: false };
  }
  const resolved = await resolveServerAuthContext({ unit });
  return {
    unit,
    canBypassSuspended: resolved.context?.platformRole === "VMV_ADMIN",
  };
}

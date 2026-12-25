import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  AlertCircle,
  FileQuestion,
  Heart,
  Plus,
  Settings,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { AddProfilePageClient } from "@/components/add-profile/AddProfilePageClient";
import { AddProfileModalTrigger } from "@/components/add-profile/AddProfileModalTrigger";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { EditSeekerBiodataClient } from "@/components/biodata/EditSeekerBiodataClient";
import { SeekerOnboarding } from "@/components/seeker/SeekerOnboarding";
import { SeekerSettingsClient } from "@/components/seeker/SeekerSettingsClient";
import { MyProfilesClient } from "@/components/seeker/MyProfilesClient";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { SharedProfileAuthRedirect } from "@/components/seeker/SharedProfileAuthRedirect";
import { SharedProfileClient } from "@/components/seeker/SharedProfileClient";
import { UnitSwitchNoticeCard } from "@/components/seeker/UnitSwitchNoticeCard";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { issueCsrfToken } from "@/lib/auth/csrf";
import { readSeekerContextCookie } from "@/lib/auth/seeker-context";
import { isTestDataEnvironmentAllowed } from "@/lib/test-data/environment";
import { resolveDefaultLegacyUnit, resolveUnitById, resolveUnitBySlug } from "@/lib/vmv/unit-resolver";
import { getProfileTerminology } from "@/lib/seeker/terminology";
import { adminConfigService } from "@/services/admin-config.service";
import { profileService } from "@/services/profile.service";
import { allianceService } from "@/services/alliance.service";
import {
  getSharedProfileForAnonymousToken,
  getSharedProfileForViewer,
  getSharedProfileMetadata,
} from "@/services/shared-profile.service";
import { seekerSubmissionService } from "@/services/seeker-submission.service";
import { seekerService } from "@/services/seeker.service";
import { sanitizeSeekerForClient } from "@/services/profile-ingestion.service";
import { submissionService } from "@/services/submission.service";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import {
  hasAdminPrecedenceForUnit,
  vmvSeekerService,
  VmvSeekerError,
} from "@/services/vmv-seeker.service";
import type { MatchSectionTab } from "@/types/alliance";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import type { VmvSeekerRecord } from "@/types/vmv-seeker";

interface UnitPaths {
  isLegacyRoute: boolean;
  unitSlugProp?: string;
  basePath: string;
  apiBasePath: string;
  feedHref: string;
  myProfileHref: string;
  matchesHref: string;
  addProfileHref: string;
  adminDashboardHref: string;
  adminSettingsHref: string;
  editBioDataPrefix: string;
  enterHref: string;
}

function buildUnitPaths(unit: UnitRecord, unitSlugParam: string | null): UnitPaths {
  if (!unitSlugParam) {
    return {
      isLegacyRoute: true,
      basePath: "/",
      apiBasePath: "/api",
      feedHref: "/feed",
      myProfileHref: "/profile",
      matchesHref: "/matches",
      addProfileHref: "/addprofile",
      adminDashboardHref: "/unitadmin",
      adminSettingsHref: `/editunit/${encodeURIComponent(unit.unitId)}`,
      editBioDataPrefix: "/editBioData",
      enterHref: `/api/units/${encodeURIComponent(unit.slug)}/seeker/enter`,
    };
  }
  const base = `/${encodeURIComponent(unit.slug)}`;
  return {
    isLegacyRoute: false,
    unitSlugProp: unit.slug,
    basePath: base,
    apiBasePath: `/api/units/${encodeURIComponent(unit.slug)}`,
    feedHref: `${base}/feed`,
    myProfileHref: `${base}/profile`,
    matchesHref: `${base}/matches`,
    addProfileHref: `${base}/addprofile`,
    adminDashboardHref: `/${encodeURIComponent(unit.slug)}`,
    adminSettingsHref: `${base}/settings`,
    editBioDataPrefix: `${base}/editBioData`,
    enterHref: `/api/units/${encodeURIComponent(unit.slug)}/seeker/enter`,
  };
}

function describeSeekerErrorCode(code: string): { title: string; message: string } {
  switch (code) {
    case "EMAIL_VERIFICATION_REQUIRED":
      return {
        title: "Verified Email Required",
        message:
          "A pending Seeker registration exists for your email in this unit, but Yet Vast Auth did not confirm email verification. Please sign in with a verified email address to complete identity linking.",
      };
    case "SEEKER_SUSPENDED":
      return {
        title: "Seeker Registration Suspended",
        message:
          "Your Seeker registration in this unit is currently suspended. Please contact your UnitAdmin for assistance.",
      };
    case "EMAIL_ALREADY_REGISTERED":
      return {
        title: "Email Already Registered",
        message:
          "This email address is already linked to another Seeker registration in this unit. Please sign in with the linked Yet Vast account or contact your UnitAdmin.",
      };
    case "IDENTITY_ALREADY_REGISTERED":
    case "ALREADY_LINKED":
      return {
        title: "Registration Conflict",
        message:
          "This registration conflicts with an existing linked Seeker identity in this unit. Please contact your UnitAdmin.",
      };
    case "UNIT_INACTIVE":
      return {
        title: "Unit Not Active",
        message: "This unit is not currently accepting Seeker registrations.",
      };
    case "EMAIL_REQUIRED":
      return {
        title: "Email Address Required",
        message:
          "A verified email address from Yet Vast Auth is required to complete Seeker registration.",
      };
    case "FIRESTORE_UNAVAILABLE":
      return {
        title: "Registration Service Temporarily Unavailable",
        message:
          "Your Yet Vast Auth session is active, but VMV Seeker persistence is temporarily unavailable. Please try again shortly.",
      };
    default:
      return {
        title: "Unable to Establish Unit Seeker Session",
        message:
          "We could not complete your Seeker registration or link for this unit. Please try again or contact your UnitAdmin.",
      };
  }
}

function renderSeekerErrorCard(code: string, retryHref?: string) {
  const { title, message } = describeSeekerErrorCode(code);
  return (
    <div
      style={{
        maxWidth: "560px",
        margin: "4rem auto",
        backgroundColor: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-lg)",
        padding: "2.5rem 2rem",
        textAlign: "center",
        boxShadow: "var(--shadow-sm)",
      }}
    >
      <ShieldAlert size={36} color="var(--destructive)" style={{ margin: "0 auto 1rem" }} />
      <h1 style={{ fontSize: "1.45rem", fontWeight: 700, margin: "0 0 0.65rem 0" }}>
        {title}
      </h1>
      <p style={{ color: "var(--muted-foreground)", lineHeight: 1.6, marginBottom: "1.5rem" }}>
        {message}
      </p>
      <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", flexWrap: "wrap" }}>
        <Link
          href="/"
          style={{
            display: "inline-block",
            padding: "0.65rem 1.25rem",
            backgroundColor: "var(--secondary)",
            color: "var(--foreground)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          ← Return Home
        </Link>
        {retryHref && code !== "SEEKER_SUSPENDED" && code !== "EMAIL_ALREADY_REGISTERED" && (
          <a
            href={retryHref}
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
            Try Again
          </a>
        )}
      </div>
    </div>
  );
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
        <strong>{unit.displayName}</strong> is not currently active on Vivaha Maha Vedika (VastMatchesVerse) (status:{" "}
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
        ← Return to Vivaha Maha Vedika
      </Link>
    </div>
  );
}

function renderSignInCard(
  title: string,
  subtitle: string,
  returnTo: string,
  extraLink?: { href: string; label: string }
) {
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

async function resolveAssignedUnitFallbackHref(
  ctx: ServerAuthorizationContext
): Promise<string> {
  const firstAssignedId = ctx.assignedUnitIds[0];
  if (!firstAssignedId) return "/unitadmin";
  try {
    const firstUnit = await resolveUnitById(firstAssignedId);
    if (firstUnit?.slug) {
      return `/${encodeURIComponent(firstUnit.slug)}`;
    }
  } catch {
    // fall back to /unitadmin
  }
  return "/unitadmin";
}

function isUnassignedUnitAdmin(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord
): boolean {
  return (
    ctx.platformRole === "UNIT_ADMIN" &&
    !ctx.assignedUnitIds.includes(unit.unitId)
  );
}

/**
 * Authoritative server-side unit-bound Seeker & UnitAdmin page guard.
 * - VMV_ADMIN and assigned UNIT_ADMIN always pass via role precedence without creating a Seeker record.
 * - Unassigned UNIT_ADMIN is strictly blocked (403 AdminUnauthorizedCard) and NEVER auto-converted to a Seeker.
 * - Seekers bound to another unit receive a UnitSwitchNoticeCard (zero silent switching).
 * - Unbound Seekers redirect to `/api/units/[unitSlug]/seeker/enter` so the Route Handler can
 *   atomically self-register / verify-email-link and set the HttpOnly `vmv_seeker_context` cookie.
 * - Bound Seekers are re-validated against `vmv_seekers` on every page render.
 */
async function evaluateSeekerUnitPageGuard(params: {
  ctx: ServerAuthorizationContext;
  unit: UnitRecord;
  paths: UnitPaths;
  currentPath: string;
  seekerError?: string;
}): Promise<
  | { ok: true; isAdmin: boolean; seeker?: VmvSeekerRecord }
  | { ok: false; node: React.ReactNode }
> {
  const { ctx, unit, paths, currentPath, seekerError } = params;
  if (hasAdminPrecedenceForUnit(ctx, unit)) {
    return { ok: true, isAdmin: true };
  }

  if (isUnassignedUnitAdmin(ctx, unit)) {
    const returnHref = await resolveAssignedUnitFallbackHref(ctx);
    return {
      ok: false,
      node: (
        <AdminUnauthorizedCard
          yvUserId={ctx.userId}
          routeLabel={currentPath}
          requiredRoleLabel={`authorized UnitAdmins assigned to ${unit.displayName}`}
          returnHref={returnHref}
          returnLabel="← Return to Assigned Unit"
        />
      ),
    };
  }

  const cookieState = await readSeekerContextCookie(ctx.user);
  if (
    cookieState.present &&
    cookieState.payload &&
    cookieState.payload.unitId !== unit.unitId
  ) {
    return {
      ok: false,
      node: (
        <UnitSwitchNoticeCard
          activeUnitSlug={cookieState.payload.unitSlug}
          requestedUnitSlug={unit.slug}
          requestedUnitName={unit.displayName}
          csrfToken={issueCsrfToken(ctx.user, "seeker-switch-unit")}
        />
      ),
    };
  }

  const enterUrl = paths.isLegacyRoute
    ? null
    : `${paths.enterHref}?next=${encodeURIComponent(currentPath)}`;

  if (!cookieState.present || !cookieState.payload) {
    if (seekerError) {
      return {
        ok: false,
        node: renderSeekerErrorCard(seekerError, enterUrl || undefined),
      };
    }
    if (!paths.isLegacyRoute && enterUrl) {
      redirect(enterUrl);
    }
    // Legacy root/default route without a dedicated slug entry redirect:
    // Still enforce suspension / require registration safely.
    try {
      const existing = await vmvSeekerService.getSeekerForUserInUnit(ctx.userId, unit.unitId);
      if (existing?.status === "SUSPENDED") {
        return { ok: false, node: renderSeekerErrorCard("SEEKER_SUSPENDED") };
      }
      if (!existing) {
        redirect(`${paths.enterHref}?next=${encodeURIComponent(currentPath)}`);
      }
      return { ok: true, isAdmin: false, seeker: existing };
    } catch (error) {
      const code =
        error instanceof VmvSeekerError
          ? error.code
          : (error as { code?: string }).code || "FIRESTORE_UNAVAILABLE";
      return { ok: false, node: renderSeekerErrorCard(code) };
    }
  }

  try {
    const validated = await vmvSeekerService.validateActiveSeekerContext(
      ctx,
      unit,
      cookieState.payload
    );
    return { ok: true, isAdmin: false, seeker: validated.seeker };
  } catch (error) {
    if (error instanceof VmvSeekerError) {
      if (error.code === "CROSS_UNIT_ACCESS_DENIED") {
        return {
          ok: false,
          node: (
            <UnitSwitchNoticeCard
              activeUnitSlug={cookieState.payload.unitSlug}
              requestedUnitSlug={unit.slug}
              requestedUnitName={unit.displayName}
              csrfToken={issueCsrfToken(ctx.user, "seeker-switch-unit")}
            />
          ),
        };
      }
      return {
        ok: false,
        node: renderSeekerErrorCard(error.code, enterUrl || undefined),
      };
    }
    const code = (error as { code?: string }).code || "FIRESTORE_UNAVAILABLE";
    return { ok: false, node: renderSeekerErrorCard(code, enterUrl || undefined) };
  }
}

export async function renderUnitHomePage(options: {
  unitSlug: string | null;
  authError?: string;
  seekerError?: string;
  unitError?: string;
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
          unit.theme.tagline ||
            `Connect with ${unit.displayName} on Vivaha Maha Vedika (VastMatchesVerse) using your verified Yet Vast identity.`,
          paths.isLegacyRoute ? paths.basePath : paths.enterHref,
          { href: `${paths.matchesHref}?tab=open`, label: "Matches" }
        )}
      </div>
    );
  }

  const guard = await evaluateSeekerUnitPageGuard({
    ctx,
    unit,
    paths,
    currentPath: paths.basePath,
    seekerError: options.seekerError,
  });
  if (!guard.ok) {
    return guard.node;
  }

  const isUnitAdminHere = ctx.unitRole === "UNIT_ADMIN";

  // UnitAdmin & VMVAdmin visiting a unit home see the Unit Dashboard directly
  // — NO duplicate "Create Bio-Data Profile" form on Unit Home.
  if (isUnitAdminHere) {
    const stats = await profileService.getAdminStats(ctx.user, false, unit);
    const testDataEnabled = isTestDataEnvironmentAllowed();

    const assignedUnitSummaries: Array<{
      unitId: string;
      displayName: string;
      slug: string;
    }> = [];
    if (ctx.platformRole === "UNIT_ADMIN" && ctx.assignedUnitIds.length > 1) {
      for (const id of ctx.assignedUnitIds) {
        try {
          const candidate = await vmvPlatformService.getUnitForEditor(ctx, id);
          assignedUnitSummaries.push({
            unitId: candidate.unitId,
            displayName: candidate.displayName,
            slug: candidate.slug,
          });
        } catch {
          // Ignore unavailable/suspended unit options in switcher
        }
      }
    }

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
        {options.authError && (
          <div
            style={{
              padding: "1rem",
              backgroundColor: "rgba(198, 40, 40, 0.1)",
              border: "1px solid var(--destructive)",
              borderRadius: "var(--radius-md)",
              color: "var(--destructive)",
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

        {assignedUnitSummaries.length > 1 && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              flexWrap: "wrap",
              padding: "0.75rem 1rem",
              backgroundColor: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
              fontSize: "0.85rem",
            }}
          >
            <span style={{ fontWeight: 600, color: "var(--muted-foreground)" }}>
              Assigned Units:
            </span>
            {assignedUnitSummaries.map((item) => {
              const active = item.unitId === unit.unitId;
              return (
                <Link
                  key={item.unitId}
                  href={`/${encodeURIComponent(item.slug)}`}
                  style={{
                    padding: "0.3rem 0.7rem",
                    borderRadius: "var(--radius-sm)",
                    textDecoration: "none",
                    fontWeight: 600,
                    backgroundColor: active ? "var(--primary)" : "var(--secondary)",
                    color: active ? "var(--primary-foreground)" : "var(--foreground)",
                    border: "1px solid var(--border)",
                  }}
                >
                  {item.displayName} (/{item.slug})
                </Link>
              );
            })}
          </div>
        )}

        <AdminDashboard
          currentUser={ctx.user}
          initialStats={stats}
          testDataEnabled={testDataEnabled}
          unitSlug={unit.isLegacyDefaultUnit ? undefined : unit.slug}
          unitDisplayName={unit.displayName}
          apiBasePath={paths.apiBasePath}
          unitBasePath={paths.isLegacyRoute ? "" : paths.basePath}
          settingsHref={paths.adminSettingsHref}
          addProfileHref={paths.addProfileHref}
          testHrefBase={`/unitadmin/test?unit=${encodeURIComponent(unit.unitId)}`}
        />
      </div>
    );
  }

  const [initialProfile, initialSubmissions, ownSeekers] = await Promise.all([
    profileService.getOwnProfile(ctx.user, unit),
    submissionService.listUserSubmissions(ctx.user, unit),
    seekerService.listOwnSeekers(ctx.user, unit),
  ]);

  const pendingSubmission = initialSubmissions.find((s) => s.status === "NOT_VERIFIED");

  // Single unified profile creation workflow lives strictly at /<unitSlug>/addprofile.
  // Unit Home never renders a second Create Bio-Data Profile form.
  return (
    <div style={{ maxWidth: "820px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      {options.authError && (
        <div
          style={{
            padding: "1rem",
            backgroundColor: "rgba(198, 40, 40, 0.1)",
            border: "1px solid var(--destructive)",
            borderRadius: "var(--radius-md)",
            color: "var(--destructive)",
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

      <div
        style={{
          backgroundColor: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-lg)",
          padding: "1.75rem",
          boxShadow: "var(--shadow-sm)",
          display: "flex",
          flexDirection: "column",
          gap: "0.9rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
          <div>
            <h1 style={{ fontSize: "1.5rem", fontWeight: 700, margin: "0 0 0.25rem 0", color: "var(--foreground)" }}>
              Welcome to {unit.displayName}
            </h1>
            <p style={{ margin: 0, fontSize: "0.92rem", color: "var(--muted-foreground)" }}>
              {unit.theme.tagline || `Manage Bride and Groom bio-data profiles and explore verified matches in ${unit.displayName}.`}
            </p>
          </div>
        </div>

        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center", fontSize: "0.9rem" }}>
          <AddProfileModalTrigger
            href={paths.addProfileHref}
            apiBasePath={paths.apiBasePath}
            unitBasePath={paths.isLegacyRoute ? "" : paths.basePath}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.45rem",
              minHeight: "40px",
              padding: "0.55rem 1.15rem",
              backgroundColor: "var(--primary)",
              color: "var(--primary-foreground)",
              border: "1px solid var(--primary)",
              borderRadius: "var(--radius-md)",
              fontWeight: 600,
              fontSize: "0.9rem",
              textDecoration: "none",
            }}
          >
            <Plus size={16} aria-hidden="true" />
            Add Profile
          </AddProfileModalTrigger>
          <Link
            href={`${paths.matchesHref}?tab=open`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.45rem",
              minHeight: "40px",
              padding: "0.55rem 1.15rem",
              borderRadius: "var(--radius-md)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--secondary)",
              color: "var(--foreground)",
              fontWeight: 600,
              fontSize: "0.9rem",
              textDecoration: "none",
            }}
          >
            <Heart size={16} aria-hidden="true" />
            Matches
          </Link>
          {!paths.isLegacyRoute && (
            <Link
              href={`${paths.basePath}/settings`}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "0.45rem",
                minHeight: "40px",
                padding: "0.55rem 1.15rem",
                borderRadius: "var(--radius-md)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--card)",
                color: "var(--foreground)",
                fontWeight: 600,
                fontSize: "0.9rem",
                textDecoration: "none",
              }}
            >
              <Settings size={16} aria-hidden="true" />
              Settings
            </Link>
          )}
        </div>
      </div>

      {pendingSubmission && (
        <div
          style={{
            backgroundColor: "rgba(161, 92, 0, 0.1)",
            border: "1px solid var(--warning)",
            borderRadius: "var(--radius-md)",
            padding: "0.95rem 1.2rem",
            color: "var(--foreground)",
            fontSize: "0.88rem",
          }}
        >
          <strong>Submission Under Review:</strong>{" "}
          {pendingSubmission.biodata.fullName} (<code>{pendingSubmission.submissionId}</code>) is awaiting UnitAdmin review.
        </div>
      )}

      {initialProfile && (
        <div
          style={{
            backgroundColor: "var(--card)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            padding: "1rem 1.25rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.6rem",
          }}
        >
          <div>
            <div style={{ fontSize: "0.88rem", fontWeight: 700, color: "var(--foreground)" }}>
              Directory Profile: {initialProfile.name}
            </div>
            <div style={{ fontSize: "0.8rem", color: "var(--muted-foreground)" }}>
              <code>{initialProfile.profileId}</code> · Status: {initialProfile.status}
            </div>
          </div>
          {unit.features.publicFeedEnabled !== false && (
            <Link
              href={paths.feedHref}
              style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--primary)", textDecoration: "underline" }}
            >
              View Directory →
            </Link>
          )}
        </div>
      )}

      {ownSeekers.length > 0 && (
        <div
          style={{
            backgroundColor: "var(--card)",
            border: "1px solid var(--brand-border)",
            borderRadius: "var(--radius-md)",
            padding: "1.1rem 1.25rem",
            display: "flex",
            flexDirection: "column",
            gap: "0.7rem",
          }}
        >
          <div style={{ fontSize: "0.92rem", fontWeight: 700, color: "var(--foreground)" }}>
            {ownSeekers.length === 1
              ? getProfileTerminology(ownSeekers[0].profileType).yourProfilesHeading(1, unit.displayName)
              : `Your Bride/Groom Bio-Data Profiles in ${unit.displayName}`}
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
                <strong>{s.fullName}</strong> ({getProfileTerminology(s.profileType).subjectLabel}) ·{" "}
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

      {ownSeekers.length === 0 && !initialProfile && (
        <div
          style={{
            backgroundColor: "var(--card)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            padding: "1.25rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
            <UserCheck size={18} color="var(--primary)" />
            <span style={{ fontSize: "0.9rem", color: "var(--muted-foreground)" }}>
              No Bride or Groom bio-data profile created in {unit.displayName} yet. Use{" "}
              <strong>Add Profile</strong> to create one.
            </span>
          </div>
          <Link
            href={paths.addProfileHref}
            style={{
              fontSize: "0.86rem",
              fontWeight: 600,
              color: "var(--primary)",
              textDecoration: "underline",
            }}
          >
            Go to Add Profile →
          </Link>
        </div>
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
      paths.isLegacyRoute
        ? "/vastalliance"
        : `${paths.enterHref}?next=${encodeURIComponent(`${paths.basePath}/onboarding`)}`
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

  const guard = await evaluateSeekerUnitPageGuard({
    ctx,
    unit,
    paths,
    currentPath: paths.isLegacyRoute ? "/vastalliance" : `${paths.basePath}/onboarding`,
  });
  if (!guard.ok) {
    return guard.node;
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

export async function renderUnitAddProfilePage(options: {
  unitSlug: string | null;
  mode?: string | null;
  method?: string | null;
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
    redirect(`${authRedirectBase}?auth_error=Please+sign+in+to+add+a+profile.`);
  }

  if (unit.status !== "ACTIVE" && ctx.platformRole !== "VMV_ADMIN") {
    return renderUnitUnavailableCard(unit);
  }

  const guard = await evaluateSeekerUnitPageGuard({
    ctx,
    unit,
    paths,
    currentPath: paths.addProfileHref,
  });
  if (!guard.ok) {
    return guard.node;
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
  const isPrivateMode = (options.mode || "").trim().toLowerCase() === "private";

  return (
    <AddProfilePageClient
      currentUser={ctx.user}
      initialBrideImageUrl={publicConfig.brideSelectionImageUrl}
      initialGroomImageUrl={publicConfig.groomSelectionImageUrl}
      initialAdminContactPhone={publicConfig.adminContactPhone}
      referenceYear={new Date().getFullYear()}
      unitSlug={paths.unitSlugProp}
      apiBasePath={paths.apiBasePath}
      unitBasePath={paths.isLegacyRoute ? "" : paths.basePath}
      addProfileHref={paths.addProfileHref}
      isPrivateMode={isPrivateMode}
      initialMethod={options.method ?? null}
    />
  );
}

export async function renderUnitEditBioDataPage(options: {
  unitSlug: string | null;
  seekerUniqueId: string;
  from?: string | null;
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

  const guard = await evaluateSeekerUnitPageGuard({
    ctx,
    unit,
    paths,
    currentPath: `${paths.editBioDataPrefix}/${encodeURIComponent(options.seekerUniqueId)}`,
  });
  if (!guard.ok) {
    return guard.node;
  }

  try {
    const seeker = await seekerService.getSeekerForEdit(
      options.seekerUniqueId,
      ctx.user,
      unit
    );
    return (
      <EditSeekerBiodataClient
        initialSeeker={sanitizeSeekerForClient(seeker)}
        currentUser={ctx.user}
        unitSlug={paths.unitSlugProp}
        apiBasePath={paths.apiBasePath}
        dashboardHref={paths.adminDashboardHref}
        myProfileHref={paths.myProfileHref}
        savedProfilesHref={`${paths.matchesHref}?tab=saved`}
        bulkImportHref={`${paths.addProfileHref}?method=bulk`}
        returnSource={options.from ?? null}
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

export async function renderUnitMyProfilePage(options: {
  unitSlug: string | null;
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
    return renderSignInCard(
      `Sign in to view My Profile — ${unit.displayName}`,
      `Sign in through Yet Vast Auth to manage your candidate profiles in ${unit.displayName}.`,
      paths.isLegacyRoute
        ? paths.myProfileHref
        : `${paths.enterHref}?next=${encodeURIComponent(paths.myProfileHref)}`
    );
  }

  const guard = await evaluateSeekerUnitPageGuard({
    ctx,
    unit,
    paths,
    currentPath: paths.myProfileHref,
  });
  if (!guard.ok) {
    return guard.node;
  }

  if (ctx.unitRole === "UNIT_ADMIN") {
    return renderUnitHomePage({ unitSlug: options.unitSlug });
  }

  const ownData = await allianceService.getOwnProfilesWithPrimary(ctx, unit);

  return (
    <MyProfilesClient
      unitSlug={unit.slug}
      unitDisplayName={unit.displayName}
      apiBasePath={paths.apiBasePath}
      addProfileHref={paths.addProfileHref}
      editBioDataPrefix={paths.editBioDataPrefix}
      matchesHref={`${paths.matchesHref}?tab=open`}
      initialProfiles={ownData.profiles}
      initialPrimaryProfileId={ownData.primaryProfileId}
      initialDefaultFilter={ownData.defaultFilter}
      primaryCsrfToken={issueCsrfToken(ctx.user, "seeker-primary-profile")}
    />
  );
}

const VALID_MATCH_TABS = new Set<MatchSectionTab>([
  "open",
  "received",
  "contacted",
  "sent",
  "saved",
  "hidden",
]);

export async function renderUnitMatchesPage(options: {
  unitSlug: string | null;
  tab?: string | null;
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

  const normalizedTab = (options.tab || "open").trim().toLowerCase() as MatchSectionTab;
  const activeTab: MatchSectionTab = VALID_MATCH_TABS.has(normalizedTab)
    ? normalizedTab
    : "open";
  const currentPath = `${paths.matchesHref}?tab=${encodeURIComponent(activeTab)}`;

  if (!ctx) {
    return renderSignInCard(
      `Sign in to explore Matches — ${unit.displayName}`,
      `Sign in through Yet Vast Auth to explore matches and alliances in ${unit.displayName}.`,
      paths.isLegacyRoute
        ? currentPath
        : `${paths.enterHref}?next=${encodeURIComponent(currentPath)}`
    );
  }

  const guard = await evaluateSeekerUnitPageGuard({
    ctx,
    unit,
    paths,
    currentPath,
  });
  if (!guard.ok) {
    return guard.node;
  }

  const initialData = await allianceService.listMatches(ctx, unit, {
    tab: activeTab,
    filter: { mode: "default" },
  });

  return (
    <MatchesClient
      unitSlug={unit.slug}
      unitDisplayName={unit.displayName}
      apiBasePath={paths.apiBasePath}
      matchesBasePath={paths.matchesHref}
      myProfileHref={paths.myProfileHref}
      addProfileHref={paths.addProfileHref}
      editBioDataPrefix={paths.editBioDataPrefix}
      initialData={initialData}
      actionCsrfToken={issueCsrfToken(ctx.user, "seeker-alliance-action")}
      commentCsrfToken={issueCsrfToken(ctx.user, "seeker-alliance-comment")}
      profileStatusCsrfToken={issueCsrfToken(ctx.user, "seeker-profile-status")}
    />
  );
}

export async function renderUnitSettingsPage(options: { unitSlug: string | null }) {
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
    return renderSignInCard(
      `Sign in to manage settings — ${unit.displayName}`,
      `Sign in through Yet Vast Auth to view your ${unit.displayName} Seeker settings.`,
      `${paths.enterHref}?next=${encodeURIComponent(`${paths.basePath}/settings`)}`
    );
  }

  if (unit.status !== "ACTIVE" && ctx.platformRole !== "VMV_ADMIN") {
    return renderUnitUnavailableCard(unit);
  }

  if (hasAdminPrecedenceForUnit(ctx, unit)) {
    const isVmvAdmin = ctx.platformRole === "VMV_ADMIN";
    return (
      <div style={{ maxWidth: "900px", margin: "0 auto" }}>
        <UnitEditorForm
          mode="edit"
          actorRole={isVmvAdmin ? "VMV_ADMIN" : "UNIT_ADMIN"}
          submitApiUrl={`/api/unitadmin/units/${encodeURIComponent(unit.unitId)}`}
          backHref={paths.basePath}
          backLabel="Back to Unit Dashboard"
          initialUnit={unit}
        />
      </div>
    );
  }

  const guard = await evaluateSeekerUnitPageGuard({
    ctx,
    unit,
    paths,
    currentPath: `${paths.basePath}/settings`,
  });
  if (!guard.ok) {
    return guard.node;
  }

  if (!guard.seeker) {
    return renderSeekerErrorCard("SEEKER_REGISTRATION_REQUIRED", paths.enterHref);
  }

  const activeUnits = await vmvPlatformService.listPublicActiveUnits().catch(() => []);
  const otherActiveUnits = activeUnits
    .filter((u) => u.unitId !== unit.unitId)
    .map((u) => ({ unitId: u.unitId, slug: u.slug, displayName: u.displayName }));

  return (
    <SeekerSettingsClient
      unitDisplayName={unit.displayName}
      unitSlug={unit.slug}
      seeker={vmvSeekerService.toSelfDto(guard.seeker)}
      profileCsrfToken={issueCsrfToken(ctx.user, "seeker-profile")}
      switchCsrfToken={issueCsrfToken(ctx.user, "seeker-switch-unit")}
      otherActiveUnits={otherActiveUnits}
    />
  );
}

export async function loadActiveUnitLayoutData(unitSlug: string): Promise<{
  unit: UnitRecord | null;
  canBypassSuspended: boolean;
  crossUnitBlocked: { activeUnitSlug: string; csrfToken: string } | null;
  unitAdminUnauthorized: { yvUserId: string; returnHref: string } | null;
}> {
  const unit = await resolveUnitBySlug(unitSlug);
  if (!unit) {
    return {
      unit: null,
      canBypassSuspended: false,
      crossUnitBlocked: null,
      unitAdminUnauthorized: null,
    };
  }
  const resolved = await resolveServerAuthContext({ unit });
  const ctx = resolved.context;

  let unitAdminUnauthorized: { yvUserId: string; returnHref: string } | null = null;
  if (ctx && isUnassignedUnitAdmin(ctx, unit)) {
    unitAdminUnauthorized = {
      yvUserId: ctx.userId,
      returnHref: await resolveAssignedUnitFallbackHref(ctx),
    };
  }

  let crossUnitBlocked: { activeUnitSlug: string; csrfToken: string } | null = null;
  if (ctx && !hasAdminPrecedenceForUnit(ctx, unit) && !unitAdminUnauthorized) {
    const cookieState = await readSeekerContextCookie(ctx.user);
    if (
      cookieState.present &&
      cookieState.payload &&
      cookieState.payload.unitId !== unit.unitId
    ) {
      crossUnitBlocked = {
        activeUnitSlug: cookieState.payload.unitSlug,
        csrfToken: issueCsrfToken(ctx.user, "seeker-switch-unit"),
      };
    }
  }

  return {
    unit,
    canBypassSuspended: ctx?.platformRole === "VMV_ADMIN",
    crossUnitBlocked,
    unitAdminUnauthorized,
  };
}

function safeDecodeRouteSegment(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

function renderSharedProfileAccessDeniedCard(returnHref: string, isNotFound = false) {
  return (
    <div
      style={{
        maxWidth: "560px",
        margin: "4rem auto",
        backgroundColor: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-xl)",
        padding: "2.5rem 2rem",
        textAlign: "center",
        boxShadow: "var(--shadow-sm)",
      }}
      role="alert"
      data-testid={isNotFound ? "shared-profile-not-found" : "shared-profile-access-denied"}
    >
      <div
        style={{
          width: "56px",
          height: "56px",
          borderRadius: "50%",
          backgroundColor: "rgba(198, 40, 40, 0.12)",
          color: "var(--destructive)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          margin: "0 auto 1rem auto",
        }}
      >
        {isNotFound ? <FileQuestion size={28} /> : <ShieldAlert size={28} />}
      </div>
      <h1 style={{ fontSize: "1.4rem", fontWeight: 700, margin: "0 0 0.5rem 0" }}>
        {isNotFound ? "Profile Not Found" : "Access Denied"}
      </h1>
      <p
        style={{
          color: "var(--muted-foreground)",
          fontSize: "0.94rem",
          lineHeight: 1.6,
          margin: "0 0 1.5rem 0",
        }}
      >
        {isNotFound
          ? "This shared profile link is no longer available."
          : "You do not have permission to view this profile."}
      </p>
      <Link
        href={returnHref}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "0.65rem 1.25rem",
          backgroundColor: "var(--primary)",
          color: "var(--primary-foreground)",
          borderRadius: "var(--radius-md)",
          fontSize: "0.9rem",
          fontWeight: 600,
          textDecoration: "none",
        }}
      >
        Return
      </Link>
    </div>
  );
}

/**
 * Generates server-verified metadata for `/[unitSlug]/profile/[profileId]`.
 * Private profiles strictly enforce author-only authorization before returning any metadata.
 */
export async function buildSharedProfilePageMetadata(options: {
  unitSlug: string | null;
  profileId: string;
  isLegacyDefault?: boolean;
  shareToken?: string | null;
}): Promise<Metadata> {
  const hasShareToken = Boolean(options.shareToken && options.shareToken.trim());
  const generic: Metadata = {
    title: "Shared Profile — Vivaha Maha Vedika",
    description: "Sign in to view this profile on Vivaha Maha Vedika.",
    robots: { index: false, follow: false, nocache: true },
    ...(hasShareToken ? { referrer: "no-referrer" as const } : {}),
    openGraph: {
      title: "Shared Profile — Vivaha Maha Vedika",
      description: "Sign in to view this profile on Vivaha Maha Vedika.",
      type: "website",
    },
    twitter: {
      card: "summary",
      title: "Shared Profile — Vivaha Maha Vedika",
      description: "Sign in to view this profile on Vivaha Maha Vedika.",
    },
  };

  let unit: UnitRecord | null = null;
  if (options.isLegacyDefault) {
    unit = await resolveDefaultLegacyUnit();
  } else if (options.unitSlug) {
    unit = await resolveUnitBySlug(options.unitSlug);
  }

  if (!unit) {
    return {
      title: "Profile Unavailable — Vivaha Maha Vedika",
      description: "This profile is not available on Vivaha Maha Vedika.",
      robots: { index: false, follow: false, nocache: true },
      ...(hasShareToken ? { referrer: "no-referrer" as const } : {}),
    };
  }

  const resolved = await resolveServerAuthContext({ unit });
  const cleanProfileId = safeDecodeRouteSegment(options.profileId);
  const meta = await getSharedProfileMetadata(resolved.context, unit, cleanProfileId, {
    shareToken: options.shareToken,
  });

  if (!meta.allowOpenGraphProfile) {
    return {
      ...generic,
      title: meta.title,
      description: meta.description,
      openGraph: {
        title: meta.title,
        description: meta.description,
        type: "website",
      },
      twitter: {
        card: "summary",
        title: meta.title,
        description: meta.description,
      },
    };
  }

  // Exact two-line shared profile preview (plus newline-separated selected details and
  // absolute primary selected photo as og:image when photos have been selected).
  let ogImageUrl: string | undefined;
  if (meta.ogImagePath) {
    let resolvedOrigin = (
      process.env.NEXT_PUBLIC_APP_ORIGIN?.trim() ||
      process.env.APP_ORIGIN?.trim() ||
      ""
    ).replace(/\/+$/, "");
    if (!resolvedOrigin) {
      try {
        const hdrs = await headers();
        const host = hdrs.get("x-forwarded-host")?.trim() || hdrs.get("host")?.trim();
        const proto =
          hdrs.get("x-forwarded-proto")?.trim().split(",")[0]?.trim() || "https";
        if (host) {
          resolvedOrigin = `${proto}://${host}`;
        }
      } catch {
        // Outside Next.js request context (e.g. unit tests)
      }
    }
    ogImageUrl = resolvedOrigin ? `${resolvedOrigin}${meta.ogImagePath}` : meta.ogImagePath;
  }

  return {
    title: meta.title,
    description: meta.description,
    robots: { index: false, follow: false, nocache: meta.nocache || hasShareToken },
    ...(hasShareToken ? { referrer: "no-referrer" as const } : {}),
    openGraph: {
      title: meta.title,
      description: meta.description,
      type: "profile",
      ...(ogImageUrl ? { images: [{ url: ogImageUrl }] } : {}),
    },
    twitter: {
      card: ogImageUrl ? "summary_large_image" : "summary",
      title: meta.title,
      description: meta.description,
      ...(ogImageUrl ? { images: [ogImageUrl] } : {}),
    },
  };
}

function renderShareLinkUnavailableCard(signInHref?: string, message?: string) {
  return (
    <div
      style={{
        maxWidth: "520px",
        margin: "4rem auto",
        backgroundColor: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-xl)",
        padding: "2.5rem 2rem",
        textAlign: "center",
        boxShadow: "var(--shadow-sm)",
      }}
      data-testid="shared-profile-link-invalid"
    >
      <h1 style={{ margin: "0 0 0.75rem", fontSize: "1.3rem", fontWeight: 700, color: "var(--foreground)" }}>
        Share Link Unavailable
      </h1>
      <p style={{ margin: "0 0 1.4rem", fontSize: "0.92rem", color: "var(--muted-foreground)", lineHeight: 1.55 }}>
        {message ||
          "This share link is invalid, expired, or has been revoked. Request a new link from the person who shared it."}
      </p>
      {signInHref && (
        <a
          href={signInHref}
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "0.65rem 1.25rem",
            backgroundColor: "var(--primary)",
            color: "var(--primary-foreground)",
            borderRadius: "var(--radius-md)",
            fontSize: "0.9rem",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          Sign in
        </a>
      )}
    </div>
  );
}

/**
 * Renders the standalone shared profile route `/[unitSlug]/profile/[profileId]`.
 * Reuses the single shared ProfileViewModal / SeekerProfileView component with zero
 * Matches list, Contacted list, Saved/Hidden lists, or UnitAdmin dashboard content.
 *
 * When a valid public-note `?share=<token>` capability link is supplied, allows viewing
 * the profile and submitting anonymous notes (without exposing any existing private notes,
 * account controls, or author identifiers).
 */
export async function renderSharedProfilePage(options: {
  unitSlug: string | null;
  profileId: string;
  isLegacyDefault?: boolean;
  authError?: string;
  shareToken?: string | null;
}) {
  const cleanProfileId = safeDecodeRouteSegment(options.profileId);
  if (!cleanProfileId) {
    notFound();
  }

  const resolved = options.isLegacyDefault
    ? await resolveServerAuthContext({
        unit: await resolveDefaultLegacyUnit(),
      })
    : await resolveServerAuthContext({ unitSlug: options.unitSlug });

  if (resolved.unitNotFound || !resolved.unit) {
    notFound();
  }

  const unit = resolved.unit;
  const paths = buildUnitPaths(unit, options.isLegacyDefault ? null : unit.slug);
  const sharedPath = `/${encodeURIComponent(unit.slug)}/profile/${encodeURIComponent(cleanProfileId)}`;
  const ctx = resolved.context;
  const rawShareToken = (options.shareToken || "").trim();

  // Case A: Explicit public-note capability link (`?share=<token>`)
  if (rawShareToken) {
    const anonResult = await getSharedProfileForAnonymousToken(
      unit,
      cleanProfileId,
      rawShareToken
    );
    if (!anonResult.ok) {
      let returnTo = sharedPath;
      const persistedUnit = await resolveUnitBySlug(unit.slug);
      if (persistedUnit) {
        returnTo = `/api/units/${encodeURIComponent(unit.slug)}/seeker/enter?next=${encodeURIComponent(sharedPath)}`;
      }
      const signInHref = !ctx
        ? `/api/auth/signin?returnTo=${encodeURIComponent(returnTo)}`
        : undefined;
      const msg =
        anonResult.reason === "REVOKED"
          ? "This share link has been revoked and can no longer be used."
          : anonResult.reason === "EXPIRED"
            ? "This share link has expired."
            : "This share link is invalid or unavailable.";
      return renderShareLinkUnavailableCard(signInHref, msg);
    }

    // If Anyone Can Add Notes is NOT enabled on this token (`VIEW_SELECTED_PROFILE`),
    // unauthenticated visitors MUST authenticate through Yet Vast Auth first and return
    // to this exact shared profile URL (including `?share=<token>`).
    if (!anonResult.allowAnonymousNotes && !ctx) {
      const fullReturnPath = `${sharedPath}?share=${encodeURIComponent(rawShareToken)}`;
      let returnTo = fullReturnPath;
      const persistedUnit = await resolveUnitBySlug(unit.slug);
      if (persistedUnit) {
        returnTo = `/api/units/${encodeURIComponent(unit.slug)}/seeker/enter?next=${encodeURIComponent(fullReturnPath)}`;
      }
      const signInHref = `/api/auth/signin?returnTo=${encodeURIComponent(returnTo)}`;
      return (
        <SharedProfileAuthRedirect
          signInHref={signInHref}
          unitDisplayName={unit.displayName}
          authError={options.authError}
        />
      );
    }

    // If the authenticated caller IS the author of this share link (and has normal access),
    // show their full authenticated view (including their Private Notes & Activity section).
    if (ctx && ctx.userId === anonResult.authorUserId) {
      const authorView = await getSharedProfileForViewer(ctx, unit, cleanProfileId);
      if (authorView.ok) {
        const returnHref =
          ctx.unitRole === "UNIT_ADMIN"
            ? paths.adminDashboardHref
            : `${paths.matchesHref}?tab=open`;
        return (
          <SharedProfileClient
            initialProfile={authorView.profile}
            initialAlliance={authorView.alliance}
            viewerRole={authorView.viewerRole}
            isPrivateProfile={authorView.isPrivateProfile}
            canEdit={authorView.canEdit}
            editHref={authorView.editHref}
            actorProfileId={authorView.actorProfileId}
            apiBasePath={paths.apiBasePath}
            returnHref={returnHref}
            shareUnit={{ unitSlug: unit.slug, unitDisplayName: unit.displayName }}
            actionCsrfToken={issueCsrfToken(ctx.user, "seeker-alliance-action")}
            commentCsrfToken={issueCsrfToken(ctx.user, "seeker-alliance-comment")}
          />
        );
      }
    }

    // Otherwise render strictly scoped anonymous share view:
    // zero unselected fields/photos, zero existing notes, zero account/edit/save/hide/share controls.
    return (
      <SharedProfileClient
        initialProfile={anonResult.profile}
        initialAlliance={null}
        viewerRole="SEEKER"
        isPrivateProfile={anonResult.isPrivateProfile}
        canEdit={false}
        editHref={null}
        actorProfileId={null}
        apiBasePath={paths.apiBasePath}
        returnHref={sharedPath}
        shareUnit={{ unitSlug: unit.slug, unitDisplayName: unit.displayName }}
        actionCsrfToken=""
        commentCsrfToken=""
        anonymousShareMode={true}
        anonymousShareToken={rawShareToken}
        allowAnonymousNotes={anonResult.allowAnonymousNotes}
        selectiveShareMode={anonResult.isSelectiveShare}
        hasSelectedContacts={anonResult.hasSelectedContacts}
      />
    );
  }

  // Case B: Unauthenticated visitor on normal link — render crawler-safe Vivaha Maha Vedika
  // shell preserving OG tags and redirecting browsers to unit login with returnTo preserved.
  if (!ctx) {
    let returnTo = sharedPath;
    const persistedUnit = await resolveUnitBySlug(unit.slug);
    if (persistedUnit) {
      returnTo = `/api/units/${encodeURIComponent(unit.slug)}/seeker/enter?next=${encodeURIComponent(sharedPath)}`;
    }
    const signInHref = `/api/auth/signin?returnTo=${encodeURIComponent(returnTo)}`;
    return (
      <SharedProfileAuthRedirect
        signInHref={signInHref}
        unitDisplayName={unit.displayName}
        authError={options.authError}
      />
    );
  }

  if (unit.status !== "ACTIVE" && ctx.platformRole !== "VMV_ADMIN") {
    return renderUnitUnavailableCard(unit);
  }

  // Revalidate Seeker unit context when not UnitAdmin/VMVAdmin (preserves sharedPath on return).
  if (!options.isLegacyDefault || (await resolveUnitBySlug(unit.slug))) {
    const guard = await evaluateSeekerUnitPageGuard({
      ctx,
      unit,
      paths: { ...paths, isLegacyRoute: false },
      currentPath: sharedPath,
    });
    if (!guard.ok) {
      return guard.node;
    }
  } else {
    const guard = await evaluateSeekerUnitPageGuard({
      ctx,
      unit,
      paths,
      currentPath: sharedPath,
    });
    if (!guard.ok) {
      return guard.node;
    }
  }

  const returnHref =
    ctx.unitRole === "UNIT_ADMIN"
      ? paths.adminDashboardHref
      : `${paths.matchesHref}?tab=open`;

  const result = await getSharedProfileForViewer(ctx, unit, cleanProfileId);
  if (!result.ok) {
    if (result.reason === "UNIT_UNAVAILABLE") {
      return renderUnitUnavailableCard(unit);
    }
    if (result.reason === "UNAUTHENTICATED") {
      redirect(`/api/auth/signin?returnTo=${encodeURIComponent(sharedPath)}`);
    }
    return renderSharedProfileAccessDeniedCard(returnHref, result.reason === "NOT_FOUND");
  }

  return (
    <SharedProfileClient
      initialProfile={result.profile}
      initialAlliance={result.alliance}
      viewerRole={result.viewerRole}
      isPrivateProfile={result.isPrivateProfile}
      canEdit={result.canEdit}
      editHref={result.editHref}
      actorProfileId={result.actorProfileId}
      apiBasePath={paths.apiBasePath}
      returnHref={returnHref}
      shareUnit={{ unitSlug: unit.slug, unitDisplayName: unit.displayName }}
      actionCsrfToken={issueCsrfToken(ctx.user, "seeker-alliance-action")}
      commentCsrfToken={issueCsrfToken(ctx.user, "seeker-alliance-comment")}
    />
  );
}

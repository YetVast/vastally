import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { ShieldAlert, Sparkles } from "lucide-react";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { UnitSwitchNoticeCard } from "@/components/seeker/UnitSwitchNoticeCard";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { readSeekerContextCookie } from "@/lib/auth/seeker-context";
import { errorCode } from "@/lib/errors";
import { signInHref, unitPaths, type UnitPaths } from "@/lib/vmv/unit-paths";
import { resolveUnitById } from "@/lib/vmv/unit-resolver";
import { hasAdminPrecedenceForUnit, vmvSeekerService } from "@/services/vmv-seeker.service";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import type { VmvSeekerRecord } from "@/types/vmv-seeker";

const SEEKER_ERRORS: Record<string, { title: string; message: string; canRetry?: boolean }> = {
  SEEKER_PENDING_APPROVAL: {
    title: "Waiting for Approval",
    message:
      "Your request to join has been sent and is waiting for the bureau's approval. You can sign in here as soon as a UnitAdmin has approved it.",
  },
  EMAIL_VERIFICATION_REQUIRED: {
    title: "Verified Email Required",
    message:
      "A pending Seeker registration exists for your email in this unit, but Yet Vast Auth did not confirm email verification. Please sign in with a verified email address to complete identity linking.",
    canRetry: true,
  },
  SEEKER_SUSPENDED: {
    title: "Seeker Registration Suspended",
    message:
      "Your Seeker registration in this unit is currently suspended. Please contact your UnitAdmin for assistance.",
  },
  EMAIL_ALREADY_REGISTERED: {
    title: "Email Already Registered",
    message:
      "This email address is already linked to another Seeker registration in this unit. Please sign in with the linked Yet Vast account or contact your UnitAdmin.",
  },
  IDENTITY_ALREADY_REGISTERED: {
    title: "Registration Conflict",
    message:
      "This registration conflicts with an existing linked Seeker identity in this unit. Please contact your UnitAdmin.",
    canRetry: true,
  },
  UNIT_INACTIVE: {
    title: "Unit Not Active",
    message: "This unit is not currently accepting Seeker registrations.",
    canRetry: true,
  },
  EMAIL_REQUIRED: {
    title: "Email Address Required",
    message:
      "A verified email address from Yet Vast Auth is required to complete Seeker registration.",
    canRetry: true,
  },
  FIRESTORE_UNAVAILABLE: {
    title: "Registration Service Temporarily Unavailable",
    message:
      "Your Yet Vast Auth session is active, but VMV Seeker persistence is temporarily unavailable. Please try again shortly.",
    canRetry: true,
  },
};
SEEKER_ERRORS.ALREADY_LINKED = SEEKER_ERRORS.IDENTITY_ALREADY_REGISTERED;

const DEFAULT_SEEKER_ERROR = {
  title: "Unable to Establish Unit Seeker Session",
  message:
    "We could not complete your Seeker registration or link for this unit. Please try again or contact your UnitAdmin.",
  canRetry: true,
};

export function renderSeekerErrorCard(code: string, retryHref: string) {
  const { title, message, canRetry } = SEEKER_ERRORS[code] ?? DEFAULT_SEEKER_ERROR;
  return (
    <NoticeCard
      title={title}
      tone="danger"
      icon={<ShieldAlert size={28} />}
      actions={
        <>
          <NoticeLink href="/" variant="secondary">
            ← Return Home
          </NoticeLink>
          {canRetry && (
            <NoticeLink href={retryHref} fullPageLoad>
              Try Again
            </NoticeLink>
          )}
        </>
      }
    >
      {message}
    </NoticeCard>
  );
}

export function renderUnitUnavailableCard(unit: UnitRecord) {
  return (
    <NoticeCard
      title={`Unit Currently ${unit.status === "SUSPENDED" ? "Suspended" : "Unavailable"}`}
      tone="warning"
      icon={<ShieldAlert size={28} />}
      actions={<NoticeLink href="/">← Return to Vivaha Maha Vedika</NoticeLink>}
    >
      <strong>{unit.displayName}</strong> is not currently active on Vivaha Maha Vedika
      (VastMatchesVerse) (status: <code>{unit.status}</code>). Please contact your UnitAdmin or Yet
      Vast platform support.
    </NoticeCard>
  );
}

export function renderSignInCard(
  title: string,
  subtitle: string,
  returnTo: string,
  extraLink?: ReactNode
) {
  return (
    <NoticeCard
      title={title}
      icon={<Sparkles size={28} />}
      actions={
        <>
          <NoticeLink href={signInHref(returnTo)} fullPageLoad>
            Sign in with Google via Yet Vast
          </NoticeLink>
          {extraLink}
        </>
      }
    >
      {subtitle}
    </NoticeCard>
  );
}

/**
 * Explains why a signed-in visitor may not enter this unit at all: a UnitAdmin of another unit is
 * never turned into a member here, and a member bound to another unit must switch explicitly.
 * Returns null when neither applies.
 */
export async function renderUnitBoundaryNotice(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord,
  routeLabel: string
): Promise<ReactNode | null> {
  if (hasAdminPrecedenceForUnit(ctx, unit)) return null;

  if (ctx.platformRole === "UNIT_ADMIN") {
    const assignedUnit = ctx.assignedUnitIds[0]
      ? await resolveUnitById(ctx.assignedUnitIds[0]).catch(() => null)
      : null;
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        routeLabel={routeLabel}
        requiredRoleLabel={`authorized UnitAdmins assigned to ${unit.displayName}`}
        returnHref={assignedUnit ? unitPaths(assignedUnit.slug).home : "/unitadmin"}
        returnLabel="← Return to Assigned Unit"
      />
    );
  }

  const { payload } = await readSeekerContextCookie(ctx.user);
  if (payload && payload.unitId !== unit.unitId) {
    return (
      <UnitSwitchNoticeCard
        activeUnitSlug={payload.unitSlug}
        requestedUnitSlug={unit.slug}
        requestedUnitName={unit.displayName}
      />
    );
  }
  return null;
}

type VisitorCheck =
  | { ok: true; isAdmin: boolean; seeker?: VmvSeekerRecord }
  | { ok: false; node: ReactNode };

/**
 * Authoritative check that a signed-in visitor may use this unit's pages.
 * - VMV_ADMIN and assigned UNIT_ADMIN pass by role and never get a Seeker record.
 * - Members without a unit cookie go through `seeker/enter`, which registers or links them.
 * - Bound members are re-validated against `vmv_seekers` on every page render.
 */
export async function checkUnitVisitor(params: {
  ctx: ServerAuthorizationContext;
  unit: UnitRecord;
  currentPath: string;
  seekerError?: string;
}): Promise<VisitorCheck> {
  const { ctx, unit, currentPath, seekerError } = params;
  if (hasAdminPrecedenceForUnit(ctx, unit)) return { ok: true, isAdmin: true };

  const boundaryNotice = await renderUnitBoundaryNotice(ctx, unit, currentPath);
  if (boundaryNotice) return { ok: false, node: boundaryNotice };

  const enterUrl = unitPaths(unit.slug).enter(currentPath);
  const { payload } = await readSeekerContextCookie(ctx.user);
  if (!payload) {
    if (seekerError) return { ok: false, node: renderSeekerErrorCard(seekerError, enterUrl) };
    redirect(enterUrl);
  }

  try {
    const { seeker } = await vmvSeekerService.validateActiveSeekerContext(ctx, unit, payload);
    return { ok: true, isAdmin: false, seeker };
  } catch (error) {
    return {
      ok: false,
      node: renderSeekerErrorCard(errorCode(error, "FIRESTORE_UNAVAILABLE"), enterUrl),
    };
  }
}

export interface UnitPage {
  unit: UnitRecord;
  paths: UnitPaths;
}

interface OpenedUnitPage extends UnitPage {
  ok: true;
  ctx: ServerAuthorizationContext;
  isAdmin: boolean;
  /** Set for members; administrators have no Seeker registration. */
  seeker?: VmvSeekerRecord;
}

/**
 * Opens a signed-in page of one unit: unknown units are 404, inactive units show a notice, signed
 * out visitors get `signedOut`, and everyone else must pass {@link checkUnitVisitor}.
 */
export async function openUnitPage(options: {
  unitSlug: string;
  path: (paths: UnitPaths) => string;
  signedOut: (page: UnitPage, currentPath: string) => ReactNode;
  seekerError?: string;
}): Promise<OpenedUnitPage | { ok: false; node: ReactNode }> {
  const { unit, context: ctx } = await resolveServerAuthContext({ unitSlug: options.unitSlug });
  if (!unit) notFound();

  const paths = unitPaths(unit.slug);
  const currentPath = options.path(paths);
  if (unit.status !== "ACTIVE" && ctx?.platformRole !== "VMV_ADMIN") {
    return { ok: false, node: renderUnitUnavailableCard(unit) };
  }
  if (!ctx) {
    return { ok: false, node: options.signedOut({ unit, paths }, currentPath) };
  }

  const visitor = await checkUnitVisitor({
    ctx,
    unit,
    currentPath,
    seekerError: options.seekerError,
  });
  return visitor.ok ? { ...visitor, unit, paths, ctx } : visitor;
}

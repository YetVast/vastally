import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { Hourglass, ShieldAlert, Store } from "lucide-react";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { UnitSwitchNoticeCard } from "@/components/seeker/UnitSwitchNoticeCard";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { readSeekerContextCookie } from "@/lib/auth/seeker-context";
import { errorCode } from "@/lib/errors";
import { unitPaths, type UnitPaths } from "@/lib/vmv/unit-paths";
import { resolveUnitById } from "@/lib/vmv/unit-resolver";
import { hasAdminPrecedenceForUnit, vmvSeekerService } from "@/services/vmv-seeker.service";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import type { VmvSeekerRecord } from "@/types/vmv-seeker";

const SEEKER_ERRORS: Record<string, { title: string; message: string; canRetry?: boolean }> = {
  SEEKER_PENDING_APPROVAL: {
    title: "Waiting for Approval",
    message:
      "Your request to join has reached the bureau. As soon as a UnitAdmin has approved it, you can sign in here.",
  },
  EMAIL_VERIFICATION_REQUIRED: {
    title: "Verified Email Required",
    message:
      "The bureau has invited your email address, but Yet Vast Auth could not confirm that it is yours. Please verify the address and sign in again.",
    canRetry: true,
  },
  SEEKER_SUSPENDED: {
    title: "Membership Suspended",
    message:
      "Your membership in this bureau is suspended at the moment. Please contact your UnitAdmin.",
  },
  EMAIL_ALREADY_REGISTERED: {
    title: "Email Already Registered",
    message:
      "Another account in this bureau already uses this email address. Please sign in with that account or contact your UnitAdmin.",
  },
  IDENTITY_ALREADY_REGISTERED: {
    title: "Account Already Registered",
    message:
      "This account already belongs to another membership in this bureau. Please contact your UnitAdmin.",
    canRetry: true,
  },
  UNIT_INACTIVE: {
    title: "Bureau Not Open",
    message: "This bureau does not take new members at the moment.",
    canRetry: true,
  },
  EMAIL_REQUIRED: {
    title: "Email Address Required",
    message: "To join a bureau, your account needs a verified email address.",
    canRetry: true,
  },
  FIRESTORE_UNAVAILABLE: {
    title: "Please Try Again in a Moment",
    message: "You are signed in, but your membership could not be loaded just now.",
    canRetry: true,
  },
};
SEEKER_ERRORS.ALREADY_LINKED = SEEKER_ERRORS.IDENTITY_ALREADY_REGISTERED;

const DEFAULT_SEEKER_ERROR = {
  title: "This Did Not Work",
  message:
    "Your membership in this bureau could not be opened. Please try again or contact your UnitAdmin.",
  canRetry: true,
};

export function renderSeekerErrorCard(code: string, retryHref: string) {
  const { title, message, canRetry } = SEEKER_ERRORS[code] ?? DEFAULT_SEEKER_ERROR;
  const isWaiting = code === "SEEKER_PENDING_APPROVAL";
  return (
    <NoticeCard
      title={title}
      tone={isWaiting ? "info" : "danger"}
      icon={isWaiting ? <Hourglass aria-hidden="true" /> : <ShieldAlert aria-hidden="true" />}
      actions={
        <>
          {canRetry && (
            <NoticeLink href={retryHref} fullPageLoad>
              Try Again
            </NoticeLink>
          )}
          <NoticeLink href="/" variant="secondary">
            Go to the Start Page
          </NoticeLink>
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
      title={unit.status === "SUSPENDED" ? "Bureau Suspended" : "Bureau Not Open Yet"}
      tone="warning"
      icon={<Store aria-hidden="true" />}
      actions={<NoticeLink href="/">Go to the Start Page</NoticeLink>}
    >
      <strong>{unit.displayName}</strong> is not open on Vivaha Maha Vedika at the moment. Please
      contact the bureau if you have questions.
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
  unit: UnitRecord
): Promise<ReactNode | null> {
  if (hasAdminPrecedenceForUnit(ctx, unit)) return null;

  if (ctx.platformRole === "UNIT_ADMIN") {
    const assignedUnit = ctx.assignedUnitIds[0]
      ? await resolveUnitById(ctx.assignedUnitIds[0]).catch(() => null)
      : null;
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        requiredRoleLabel={`the UnitAdmins of ${unit.displayName}`}
        returnHref={assignedUnit ? unitPaths(assignedUnit.slug).home : "/unitadmin"}
        returnLabel="Go to Your Unit"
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

  const boundaryNotice = await renderUnitBoundaryNotice(ctx, unit);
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

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { FileQuestion, ShieldAlert } from "lucide-react";
import { SharedProfileAuthRedirect } from "@/components/seeker/SharedProfileAuthRedirect";
import { SharedProfileClient } from "@/components/seeker/SharedProfileClient";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { getRequestOrigin } from "@/lib/auth/request-origin";
import { checkUnitVisitor, renderUnitUnavailableCard } from "@/lib/vmv/unit-page-shell";
import { signInHref, unitPaths } from "@/lib/vmv/unit-paths";
import {
  getSharedProfileForAnonymousToken,
  getSharedProfileForViewer,
  getSharedProfileMetadata,
} from "@/services/shared-profile.service";

interface SharedProfilePageOptions {
  unitSlug: string;
  profileId: string;
  shareToken?: string | null;
}

function decodeRouteSegment(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

async function resolvePublicOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_APP_ORIGIN?.trim() || process.env.APP_ORIGIN?.trim();
  return configured?.replace(/\/+$/, "") || (await getRequestOrigin()) || "";
}

function buildMetadata(params: {
  title: string;
  description: string;
  hasShareToken: boolean;
  type: "website" | "profile";
  imageUrl?: string;
  nocache?: boolean;
}): Metadata {
  const { title, description, hasShareToken, type, imageUrl, nocache = true } = params;
  return {
    title,
    description,
    robots: { index: false, follow: false, nocache },
    // The share token is in the address; never pass it on to other sites.
    ...(hasShareToken ? { referrer: "no-referrer" as const } : {}),
    openGraph: { title, description, type, ...(imageUrl ? { images: [{ url: imageUrl }] } : {}) },
    twitter: {
      card: imageUrl ? "summary_large_image" : "summary",
      title,
      description,
      ...(imageUrl ? { images: [imageUrl] } : {}),
    },
  };
}

/** Page title and link preview for `/[unitSlug]/profile/[profileId]`. */
export async function buildSharedProfilePageMetadata(
  options: SharedProfilePageOptions
): Promise<Metadata> {
  const hasShareToken = Boolean(options.shareToken?.trim());
  const { unit, context } = await resolveServerAuthContext({ unitSlug: options.unitSlug });
  if (!unit) {
    return buildMetadata({
      title: "Profile Unavailable — Vivaha Maha Vedika",
      description: "This profile is not available on Vivaha Maha Vedika.",
      hasShareToken,
      type: "website",
    });
  }

  const meta = await getSharedProfileMetadata(
    context,
    unit,
    decodeRouteSegment(options.profileId),
    { shareToken: options.shareToken }
  );
  return buildMetadata({
    title: meta.title,
    description: meta.description,
    hasShareToken,
    type: meta.allowOpenGraphProfile ? "profile" : "website",
    ...(meta.allowOpenGraphProfile
      ? {
          nocache: true,
          imageUrl: meta.ogImagePath
            ? `${await resolvePublicOrigin()}${meta.ogImagePath}`
            : undefined,
        }
      : {}),
  });
}

function renderShareLinkUnavailableCard(
  reason: string,
  signInUrl: string | null
) {
  const message =
    reason === "REVOKED"
      ? "This share link has been revoked and can no longer be used."
      : reason === "EXPIRED"
        ? "This share link has expired."
        : "This share link is invalid or unavailable.";
  return (
    <NoticeCard
      title="Share Link Unavailable"
      testId="shared-profile-link-invalid"
      actions={
        signInUrl && (
          <NoticeLink href={signInUrl} fullPageLoad>
            Sign in
          </NoticeLink>
        )
      }
    >
      {message}
    </NoticeCard>
  );
}

function renderProfileRefusedCard(returnHref: string, isNotFound: boolean) {
  return (
    <NoticeCard
      title={isNotFound ? "Profile Not Found" : "Access Denied"}
      tone="danger"
      role="alert"
      testId={isNotFound ? "shared-profile-not-found" : "shared-profile-access-denied"}
      icon={isNotFound ? <FileQuestion size={28} /> : <ShieldAlert size={28} />}
      actions={<NoticeLink href={returnHref}>Return</NoticeLink>}
    >
      {isNotFound
        ? "This shared profile link is no longer available."
        : "You do not have permission to view this profile."}
    </NoticeCard>
  );
}

/**
 * The standalone shared profile page `/[unitSlug]/profile/[profileId]`. It shows one profile and
 * nothing else of the unit.
 *
 * With a valid `?share=<token>` link it shows exactly what the author chose to share; without one
 * the visitor must be signed in and allowed to see the profile.
 */
export async function renderSharedProfilePage(
  options: SharedProfilePageOptions & { authError?: string }
) {
  const profileId = decodeRouteSegment(options.profileId);
  if (!profileId) notFound();

  const { unit, context: ctx } = await resolveServerAuthContext({ unitSlug: options.unitSlug });
  if (!unit) notFound();

  const paths = unitPaths(unit.slug);
  const profilePath = paths.sharedProfile(profileId);
  const shareUnit = { unitSlug: unit.slug, unitDisplayName: unit.displayName };
  const returnHref =
    ctx?.unitRole === "UNIT_ADMIN" ? paths.home : `${paths.matches}?tab=open`;

  const requireSignIn = (returnPath: string) => (
    <SharedProfileAuthRedirect
      signInHref={signInHref(paths.enter(returnPath))}
      unitDisplayName={unit.displayName}
      authError={options.authError}
    />
  );
  const renderViewer = (
    view: Extract<Awaited<ReturnType<typeof getSharedProfileForViewer>>, { ok: true }>
  ) => (
    <SharedProfileClient
      initialProfile={view.profile}
      initialAlliance={view.alliance}
      viewerRole={view.viewerRole}
      isPrivateProfile={view.isPrivateProfile}
      canEdit={view.canEdit}
      editHref={view.editHref}
      actorProfileId={view.actorProfileId}
      returnHref={returnHref}
      shareUnit={shareUnit}
    />
  );

  const shareToken = options.shareToken?.trim();
  if (shareToken) {
    const shared = await getSharedProfileForAnonymousToken(unit, profileId, shareToken);
    if (!shared.ok) {
      return renderShareLinkUnavailableCard(
        shared.reason,
        ctx ? null : signInHref(paths.enter(profilePath))
      );
    }
    if (!shared.allowAnonymousNotes && !ctx) {
      return requireSignIn(`${profilePath}?share=${encodeURIComponent(shareToken)}`);
    }
    // The link's own author sees their full signed-in view, including private notes.
    if (ctx && ctx.userId === shared.authorUserId) {
      const authorView = await getSharedProfileForViewer(ctx, unit, profileId);
      if (authorView.ok) return renderViewer(authorView);
    }
    return (
      <SharedProfileClient
        initialProfile={shared.profile}
        initialAlliance={null}
        viewerRole="SEEKER"
        isPrivateProfile={shared.isPrivateProfile}
        canEdit={false}
        editHref={null}
        actorProfileId={null}
        returnHref={profilePath}
        shareUnit={shareUnit}
        anonymousShareMode
        anonymousShareToken={shareToken}
        allowAnonymousNotes={shared.allowAnonymousNotes}
        selectiveShareMode
        hasSelectedContacts={shared.hasSelectedContacts}
      />
    );
  }

  if (!ctx) return requireSignIn(profilePath);
  if (unit.status !== "ACTIVE" && ctx.platformRole !== "VMV_ADMIN") {
    return renderUnitUnavailableCard(unit);
  }
  const visitor = await checkUnitVisitor({ ctx, unit, currentPath: profilePath });
  if (!visitor.ok) return visitor.node;

  const view = await getSharedProfileForViewer(ctx, unit, profileId);
  if (view.ok) return renderViewer(view);
  if (view.reason === "UNIT_UNAVAILABLE") return renderUnitUnavailableCard(unit);
  if (view.reason === "UNAUTHENTICATED") redirect(signInHref(profilePath));
  return renderProfileRefusedCard(returnHref, view.reason === "NOT_FOUND");
}

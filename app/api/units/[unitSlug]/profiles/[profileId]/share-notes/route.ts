import { json } from "@/lib/api/responses";
import { publicRoute, readMemberJson, text } from "@/lib/api/route";
import { assertSameOriginMutation } from "@/lib/auth/csrf";
import { extractObservedClientIp } from "@/lib/seeker/network-ip";
import { deriveEphemeralIpBucketKey } from "@/lib/seeker/share-token";
import { requireUnitBySlug } from "@/lib/vmv/unit-resolver";
import { profileShareService } from "@/services/profile-share.service";
import type { AnonymousNoteClientMetadata } from "@/types/profile-share";

/** Adds a note through a share link. No account is needed; the link's token is the permission. */
export const POST = publicRoute<{ unitSlug: string; profileId: string }>(
  async ({ request, params }) => {
    assertSameOriginMutation(request);
    const unit = await requireUnitBySlug(params.unitSlug);
    const body = await readMemberJson(request);
    const observedIp = extractObservedClientIp(request.headers);

    return json(
      await profileShareService.submitAnonymousNote({
        unit,
        profileId: params.profileId,
        rawToken: text(body.shareToken) ?? "",
        rawMessage: text(body.message) ?? "",
        honeypot: body.honeypot,
        ipBucketKey: deriveEphemeralIpBucketKey(request.headers),
        observedIpAddress: observedIp.ipAddress,
        ipSource: observedIp.source,
        userAgentHeader: request.headers.get("user-agent"),
        refererHeader: request.headers.get("referer"),
        clientMetadata:
          body.clientMetadata && typeof body.clientMetadata === "object"
            ? (body.clientMetadata as AnonymousNoteClientMetadata)
            : null,
      }),
      201
    );
  }
);

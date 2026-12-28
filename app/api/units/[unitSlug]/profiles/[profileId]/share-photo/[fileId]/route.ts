import { fileResponse } from "@/lib/api/responses";
import { publicRoute } from "@/lib/api/route";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { requireUnitBySlug } from "@/lib/vmv/unit-resolver";
import { profileShareService } from "@/services/profile-share.service";

/** A photo the author chose to include in a share link. */
export const GET = publicRoute<{ unitSlug: string; profileId: string; fileId: string }>(
  async ({ request, params }) => {
    const photo = await profileShareService.getSharedPhotoContentByToken(
      await requireUnitBySlug(params.unitSlug),
      params.profileId,
      params.fileId,
      request.nextUrl.searchParams.get("share"),
      { isSignedIn: (await resolveServerAuthContext()).context !== null }
    );
    return fileResponse({ ...photo, fileName: photo.originalFileName || "photo" });
  }
);

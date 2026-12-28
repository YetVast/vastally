import { fileResponse } from "@/lib/api/responses";
import { unitMemberRoute } from "@/lib/api/route";
import { HttpError } from "@/lib/errors";
import { requireProfileAccess } from "@/services/profile-access.service";
import { readCandidatePhoto } from "@/services/seeker-file.service";

export const GET = unitMemberRoute<{
  unitSlug: string;
  candidateProfileId: string;
  fileId: string;
}>(async ({ params, ctx, unit }) => {
  const { seeker } = await requireProfileAccess(
    ctx,
    unit,
    params.candidateProfileId,
    "Forbidden: You are not authorized to view photos for this profile."
  );
  if (!seeker) throw new HttpError(404, "Photo not found.");
  const photo = await readCandidatePhoto(seeker, params.fileId, unit);
  return fileResponse(
    { ...photo, fileName: photo.originalFileName || "photo" },
    { cacheSeconds: 300 }
  );
});

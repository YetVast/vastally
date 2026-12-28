import { fileResponse } from "@/lib/api/responses";
import { unitFileRoute } from "@/lib/api/route";
import { HttpError } from "@/lib/errors";
import {
  fetchGitHubFileContent,
  isPathWithinSeekerFolder,
  isPathWithinUnitBoundary,
  isUnitSelectionImagePath,
} from "@/lib/github/github-storage";

/** Streams a file from the private storage repository to someone allowed to see it. */
export const GET = unitFileRoute(async ({ request, ctx, unit, isAdmin, seeker }) => {
  const path = request.nextUrl.searchParams.get("path");
  if (!path) throw new HttpError(400, "path parameter is required");
  if (!path.startsWith("appData/") || path.includes("..") || path.includes("\\")) {
    throw new HttpError(400, "Invalid path");
  }
  if (!isPathWithinUnitBoundary(path, unit)) {
    throw new HttpError(403, "Forbidden: Cross-unit file access denied.");
  }

  const isSelectionImage = isUnitSelectionImagePath(path, unit);
  const ownFolderIds = [ctx.userId, seeker?.seekerId, seeker?.previousPendingSeekerId];
  const isOwnFile = ownFolderIds.some((id) => id && isPathWithinSeekerFolder(path, id, unit));
  if (!isSelectionImage && !isAdmin && !isOwnFile) throw new HttpError(403, "Forbidden");

  const file = await fetchGitHubFileContent(path, unit);
  if (!file) throw new HttpError(404, "File not found");
  return fileResponse(
    { ...file, fileName: path.split("/").pop() || "document" },
    { cacheSeconds: isSelectionImage ? 300 : undefined }
  );
});

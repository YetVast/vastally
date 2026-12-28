import { fileResponse, json } from "@/lib/api/responses";
import { unitMemberRoute } from "@/lib/api/route";
import { seekerFileService } from "@/services/seeker-file.service";

interface Params {
  unitSlug: string;
  seekerUniqueId: string;
  fileId: string;
}

export const GET = unitMemberRoute<Params>(async ({ params, ctx, unit }) => {
  const { buffer, contentType, file } = await seekerFileService.getFileContentForPreview(
    params.seekerUniqueId,
    params.fileId,
    ctx,
    unit
  );
  return fileResponse({
    buffer,
    contentType,
    fileName: file.originalFileName || file.storedFileName,
  });
});

export const DELETE = unitMemberRoute<Params>(async ({ params, ctx, unit }) =>
  json(await seekerFileService.deleteFile(params.seekerUniqueId, params.fileId, ctx, unit))
);

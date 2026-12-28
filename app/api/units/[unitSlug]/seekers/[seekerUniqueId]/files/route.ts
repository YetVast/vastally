import { json } from "@/lib/api/responses";
import { readForm, toUpload, unitMemberRoute } from "@/lib/api/route";
import { limitRequests } from "@/lib/utils/rate-limit";
import { seekerFileService } from "@/services/seeker-file.service";

interface Params {
  unitSlug: string;
  seekerUniqueId: string;
}

export const GET = unitMemberRoute<Params>(async ({ params, ctx, unit }) =>
  json(await seekerFileService.listFiles(params.seekerUniqueId, ctx, unit))
);

/** Adds photos or biodata files. Where they are stored is decided by the server, never the form. */
export const POST = unitMemberRoute<Params>(async ({ request, params, ctx, unit }) => {
  limitRequests("upload", ctx.user.yvUserId);
  const form = await readForm(request);
  const files = [...form.getAll("files[]"), ...form.getAll("file")].filter(
    (value) => value instanceof File
  );
  const uploads = await Promise.all(files.map(toUpload));
  return json(await seekerFileService.uploadFiles(params.seekerUniqueId, uploads, ctx, unit), 201);
});

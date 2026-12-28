import { json } from "@/lib/api/responses";
import { vmvAdminRoute } from "@/lib/api/route";
import { checkGitHubConnectionStatus, provisionVmvRepository } from "@/lib/github/github-storage-auth";
import { CentralStorageError } from "@/lib/github/yetvast-central-storage-client";

/** Prepares the central storage repository. VMVAdmin sees the exact reason when that fails. */
export const POST = vmvAdminRoute(async ({ request }) => {
  const { origin } = request.nextUrl;
  try {
    const { alreadyExists } = await provisionVmvRepository(origin);
    return json({ alreadyExists, status: await checkGitHubConnectionStatus(origin) });
  } catch (error) {
    if (!(error instanceof CentralStorageError)) throw error;
    const { message, code, category, remediation, status } = error;
    return json({ error: message, code, category, remediation }, status);
  }
});

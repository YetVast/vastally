import { isAuthError } from "@yetvast/auth";
import { createConnectionCentreDiagnosticsHandler } from "@yetvast/auth/server";
import type { NextRequest } from "next/server";
import { errorResponse, json } from "@/lib/api/responses";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { createVmvAuthClient } from "@/lib/auth/oauth";
import { limitRequests } from "@/lib/utils/rate-limit";

export const dynamic = "force-dynamic";

/** Connection health shown by the Yet Vast Auth Connection Centre. */
async function handleDiagnostics(request: NextRequest): Promise<Response> {
  const { context } = await resolveServerAuthContext({ resolveUnitRoles: false });
  if (!context?.userId) {
    return json(
      {
        error: "UNAUTHORIZED",
        message: "Authentication is required to access connection diagnostics.",
      },
      401
    );
  }

  const requestOrigin = request.nextUrl.origin;
  try {
    limitRequests("connectionCheck", context.userId);
    const { authClient } = createVmvAuthClient({ requestOrigin });
    const handler = createConnectionCentreDiagnosticsHandler({
      authClient,
      expectedOrigin:
        process.env.NEXT_PUBLIC_APP_ORIGIN?.trim() ||
        process.env.APP_ORIGIN?.trim() ||
        requestOrigin,
      resolveUserContext: () => ({ yvUserId: context.userId, scope: "end_user" }),
    });
    return await handler(request);
  } catch (error) {
    if (!isAuthError(error)) return errorResponse(error);
    const { code, safeMessage, httpStatus } = error;
    return json(
      { error: code, message: safeMessage },
      httpStatus >= 400 && httpStatus < 600 ? httpStatus : 500
    );
  }
}

export { handleDiagnostics as GET, handleDiagnostics as POST };

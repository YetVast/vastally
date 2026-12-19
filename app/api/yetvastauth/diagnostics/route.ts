import { isAuthError } from "@yetvast/auth";
import { createConnectionCentreDiagnosticsHandler } from "@yetvast/auth/server";
import { NextRequest, NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { createVmvAuthClient } from "@/lib/auth/oauth";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

async function handleDiagnostics(request: NextRequest): Promise<Response> {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context || !resolved.context.userId) {
    return NextResponse.json(
      {
        error: "UNAUTHORIZED",
        message: "Authentication is required to access connection diagnostics.",
      },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const requestOrigin = request.nextUrl.origin;
  const expectedOrigin =
    process.env.NEXT_PUBLIC_APP_ORIGIN?.trim() ||
    process.env.APP_ORIGIN?.trim() ||
    requestOrigin;

  let authClient;
  try {
    ({ authClient } = createVmvAuthClient({ requestOrigin }));
  } catch (err) {
    const status =
      isAuthError(err) && err.httpStatus >= 400 && err.httpStatus < 600
        ? err.httpStatus
        : 500;
    const code = isAuthError(err) ? err.code : "CONFIGURATION_INVALID";
    const message = isAuthError(err)
      ? err.safeMessage
      : "Application authentication configuration is invalid.";

    return NextResponse.json(
      { error: code, message },
      { status, headers: NO_STORE_HEADERS },
    );
  }

  const canonicalYvUserId = resolved.context.userId;
  const handler = createConnectionCentreDiagnosticsHandler({
    authClient,
    expectedOrigin,
    resolveUserContext: () => ({
      yvUserId: canonicalYvUserId,
      scope: "end_user",
    }),
  });

  return handler(request);
}

export async function GET(request: NextRequest): Promise<Response> {
  return handleDiagnostics(request);
}

export async function POST(request: NextRequest): Promise<Response> {
  return handleDiagnostics(request);
}

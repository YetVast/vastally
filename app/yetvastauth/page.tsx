import { redirect } from "next/navigation";
import { isAuthError, type ConnectionDiagnosticsReport } from "@yetvast/auth";
import { ConnectionCentreView } from "@yetvast/auth-ui";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { createVmvAuthClient } from "@/lib/auth/oauth";
import { getRequestOrigin } from "@/lib/auth/request-origin";
import "@/components/yetvastauth/connection-centre.css";

export const dynamic = "force-dynamic";

export const metadata = { title: "Yet Vast Auth" };

export default async function YetVastAuthConnectionCentrePage() {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context || !resolved.context.userId) {
    redirect("/api/auth/signin?returnTo=/yetvastauth");
  }

  let initialReport: ConnectionDiagnosticsReport | null = null;
  let initialError: string | null = null;

  try {
    const { authClient } = createVmvAuthClient({ requestOrigin: await getRequestOrigin() });
    initialReport = await authClient.runConnectionDiagnostics({
      yvUserId: resolved.context.userId,
      scope: "end_user",
      live: true,
    });
  } catch (err) {
    initialError = isAuthError(err)
      ? err.safeMessage
      : "Unable to load connection diagnostics from Yet Vast Auth right now.";
  }

  return (
    <section
      className="yvConnectionCentreScope"
      aria-label="Yet Vast Auth Connection Centre"
    >
      <ConnectionCentreView
        initialReport={initialReport}
        initialError={initialError}
        recheckUrl="/api/yetvastauth/diagnostics"
        applicationName={initialReport?.application.application.name ?? "VastMatchesVerse"}
      />
    </section>
  );
}

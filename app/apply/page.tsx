import Link from "next/link";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import { UnitApplicationForm } from "@/components/vmv/UnitApplicationForm";

export const dynamic = "force-dynamic";

export default async function ApplyUnitPage() {
  const [resolved, platformSettings] = await Promise.all([
    resolveServerAuthContext(),
    vmvPlatformService.getPlatformSettings(),
  ]);

  if (!resolved.context) {
    return (
      <div
        style={{
          maxWidth: 540,
          margin: "3rem auto",
          padding: "2.25rem",
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-xl)",
          textAlign: "center",
          boxShadow: "var(--shadow-sm)",
        }}
      >
        <h1 style={{ margin: "0 0 0.75rem 0", fontSize: "1.6rem", fontWeight: 800 }}>
          Launch a Matrimony Unit
        </h1>
        <p style={{ color: "var(--muted-foreground)", lineHeight: 1.6, marginBottom: "1.5rem" }}>
          Sign in with your Google account via Yet Vast Auth to submit a matrimony unit application and track approval status.
        </p>
        <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", flexWrap: "wrap" }}>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/api/auth/signin?returnTo=/apply"
            style={{
              padding: "0.7rem 1.35rem",
              background: "var(--primary)",
              color: "var(--primary-foreground)",
              borderRadius: "var(--radius-md)",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            Sign in with Google to Apply
          </a>
          <Link
            href="/"
            style={{
              padding: "0.7rem 1.2rem",
              background: "var(--secondary)",
              color: "var(--secondary-foreground)",
              borderRadius: "var(--radius-md)",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            ← Back Home
          </Link>
        </div>
      </div>
    );
  }

  const applications = await vmvPlatformService.listOwnApplications(
    resolved.context.user
  );

  return (
    <UnitApplicationForm
      initialApplications={applications}
      applicationsOpen={platformSettings.applicationsOpen}
    />
  );
}

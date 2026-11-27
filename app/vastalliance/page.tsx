import { getSessionUser } from "@/lib/auth/session";
import { seekerSubmissionService } from "@/services/seeker-submission.service";
import { adminConfigService } from "@/services/admin-config.service";
import { SeekerOnboarding } from "@/components/seeker/SeekerOnboarding";
import Link from "next/link";

/**
 * /vastalliance – The Seeker Onboarding entry point.
 * Shows the onboarding flow for authenticated Match Seekers.
 * Admins are directed to the admin dashboard (or /testasseeker for testing).
 */
export default async function VastAlliancePage() {
  const user = await getSessionUser();

  if (!user) {
    return (
      <div
        style={{
          maxWidth: 520,
          margin: "4rem auto",
          padding: "2.5rem",
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-xl)",
          textAlign: "center",
        }}
      >
        <h1 style={{ fontSize: "1.5rem", fontWeight: 700, margin: "0 0 1rem 0" }}>
          Sign in to continue
        </h1>
        <p style={{ color: "var(--muted-foreground)", marginBottom: "1.5rem" }}>
          You must be signed in to access VastAlliance onboarding.
        </p>
        <a
          href="/api/auth/signin"
          style={{
            display: "inline-block",
            padding: "0.65rem 1.4rem",
            background: "var(--primary)",
            color: "var(--primary-foreground)",
            borderRadius: "var(--radius-md)",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          Sign In
        </a>
      </div>
    );
  }

  if (user.role === "ADMIN") {
    return (
      <div
        style={{
          maxWidth: 520,
          margin: "4rem auto",
          padding: "2.5rem",
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-xl)",
          textAlign: "center",
        }}
      >
        <h1 style={{ fontSize: "1.5rem", fontWeight: 700, margin: "0 0 1rem 0" }}>
          Administrator Account
        </h1>
        <p style={{ color: "var(--muted-foreground)", marginBottom: "1.5rem" }}>
          As an administrator, please use the Admin Dashboard or the isolated Seeker Test Route.
        </p>
        <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", flexWrap: "wrap" }}>
          <Link
            href="/adminDahsboard"
            style={{
              display: "inline-block",
              padding: "0.65rem 1.4rem",
              background: "var(--primary)",
              color: "var(--primary-foreground)",
              borderRadius: "var(--radius-md)",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            Go to Admin Dashboard →
          </Link>
          <Link
            href="/testasseeker"
            style={{
              display: "inline-block",
              padding: "0.65rem 1.4rem",
              background: "var(--secondary)",
              color: "var(--primary)",
              border: "1px solid var(--brand-border)",
              borderRadius: "var(--radius-md)",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            Test Seeker Flow
          </Link>
        </div>
      </div>
    );
  }

  const [existingSubmission, publicConfig] = await Promise.all([
    seekerSubmissionService.getOwnSubmission(user),
    adminConfigService.getPublicConfig(),
  ]);

  return (
    <div style={{ maxWidth: "800px", margin: "0 auto" }}>
      <SeekerOnboarding
        currentUser={user}
        existingSubmission={existingSubmission}
        brideImageUrl={publicConfig.brideSelectionImageUrl}
        groomImageUrl={publicConfig.groomSelectionImageUrl}
        isTestMode={false}
      />
    </div>
  );
}

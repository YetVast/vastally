import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { adminConfigService } from "@/services/admin-config.service";
import { TestSeekerWorkbench } from "./TestSeekerWorkbench";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";

/**
 * /testasseeker – Admin-only controlled simulation route for testing the full seeker onboarding flow.
 */
export default async function TestAsSeekerPage() {
  const user = await getSessionUser();

  if (!user) {
    redirect("/?auth_error=Authentication+required+to+access+seeker+testing+routes.");
  }

  if (user.role !== "ADMIN") {
    return (
      <div
        style={{
          maxWidth: "600px",
          margin: "4rem auto",
          backgroundColor: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-lg)",
          padding: "2.5rem",
          textAlign: "center",
          boxShadow: "var(--shadow-sm)",
        }}
      >
        <div
          style={{
            width: "56px",
            height: "56px",
            backgroundColor: "rgba(198, 40, 40, 0.12)",
            color: "var(--destructive)",
            borderRadius: "50%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            margin: "0 auto 1.25rem auto",
          }}
        >
          <ShieldAlert size={28} />
        </div>

        <h1 style={{ fontSize: "1.5rem", fontWeight: 700, margin: "0 0 0.5rem 0" }}>
          403 — Unauthorized Access
        </h1>
        <p style={{ fontSize: "0.95rem", color: "var(--muted-foreground)", lineHeight: 1.6, marginBottom: "1.5rem" }}>
          Your account (<strong>{user.yvUserId}</strong>) does not have administrator privileges.
          The <code>/testasseeker</code> route is restricted strictly to authorized administrators.
        </p>
        <Link
          href="/"
          style={{
            display: "inline-block",
            padding: "0.65rem 1.25rem",
            backgroundColor: "var(--primary)",
            color: "var(--primary-foreground)",
            borderRadius: "var(--radius-md)",
            fontSize: "0.9rem",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          ← Return Home
        </Link>
      </div>
    );
  }

  const publicConfig = await adminConfigService.getPublicConfig();

  return (
    <TestSeekerWorkbench
      currentUser={user}
      brideImageUrl={publicConfig.brideSelectionImageUrl}
      groomImageUrl={publicConfig.groomSelectionImageUrl}
    />
  );
}

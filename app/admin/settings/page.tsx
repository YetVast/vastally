import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { adminConfigService } from "@/services/admin-config.service";
import { AdminSettingsForm } from "./AdminSettingsForm";
import { ShieldAlert } from "lucide-react";
import Link from "next/link";

export default async function AdminSettingsPage() {
  const user = await getSessionUser();

  if (!user) {
    redirect("/?auth_error=Please+sign+in+to+access+admin+settings.");
  }

  if (user.role !== "ADMIN") {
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
        <ShieldAlert size={40} color="var(--destructive)" style={{ margin: "0 auto 1rem" }} />
        <h1 style={{ fontSize: "1.5rem", fontWeight: 700, margin: "0 0 0.75rem" }}>
          403 — Unauthorized
        </h1>
        <p style={{ color: "var(--muted-foreground)", marginBottom: "1.5rem" }}>
          Admin settings are only accessible to administrators.
        </p>
        <Link
          href="/"
          style={{
            padding: "0.65rem 1.25rem",
            background: "var(--primary)",
            color: "var(--primary-foreground)",
            borderRadius: "var(--radius-md)",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          ← Return Home
        </Link>
      </div>
    );
  }

  const config = await adminConfigService.getConfig(user);

  return <AdminSettingsForm initialConfig={config} />;
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { FileQuestion, ShieldAlert } from "lucide-react";
import { getSessionUser } from "@/lib/auth/session";
import { seekerService } from "@/services/seeker.service";
import { EditSeekerBiodataClient } from "@/components/biodata/EditSeekerBiodataClient";

export const dynamic = "force-dynamic";

export default async function EditBioDataPage({
  params,
}: {
  params: Promise<{ seekerUniqueId: string }>;
}) {
  const user = await getSessionUser();

  if (!user) {
    redirect("/?auth_error=Please+sign+in+to+edit+bio-data.");
  }

  const { seekerUniqueId } = await params;

  try {
    const seeker = await seekerService.getSeekerForEdit(seekerUniqueId, user);
    return <EditSeekerBiodataClient initialSeeker={seeker} currentUser={user} />;
  } catch (err) {
    const status = (err as { status?: number }).status || 500;

    if (status === 404) {
      return (
        <div
          style={{
            maxWidth: "580px",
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
              backgroundColor: "var(--secondary)",
              color: "var(--primary)",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 1.25rem auto",
            }}
          >
            <FileQuestion size={28} />
          </div>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 700, margin: "0 0 0.5rem 0" }}>
            404 — Seeker Profile Not Found
          </h1>
          <p style={{ fontSize: "0.95rem", color: "var(--muted-foreground)", lineHeight: 1.6, marginBottom: "1.5rem" }}>
            No seeker profile matching ID <code>{seekerUniqueId}</code> could be found.
          </p>
          <Link
            href={user.role === "ADMIN" ? "/adminDahsboard" : "/"}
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

        <h1
          style={{
            fontSize: "1.5rem",
            fontWeight: 700,
            color: "var(--foreground)",
            margin: "0 0 0.5rem 0",
          }}
        >
          403 — Unauthorized Access
        </h1>
        <p
          style={{
            fontSize: "0.95rem",
            color: "var(--muted-foreground)",
            lineHeight: 1.6,
            marginBottom: "1.5rem",
          }}
        >
          Your account (<strong>{user.yvUserId}</strong>) does not have permission to edit this bio-data profile. Only an authorized administrator or the linked profile owner may access this page.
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
          ← Return to My Profile
        </Link>
      </div>
    );
  }
}

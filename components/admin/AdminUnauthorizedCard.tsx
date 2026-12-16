import Link from "next/link";
import { ShieldAlert } from "lucide-react";

interface AdminUnauthorizedCardProps {
  yvUserId: string;
  routeLabel: string;
  requiredRoleLabel?: string;
  returnHref?: string;
  returnLabel?: string;
}

export function AdminUnauthorizedCard({
  yvUserId,
  routeLabel,
  requiredRoleLabel = "authorized UnitAdmins",
  returnHref = "/",
  returnLabel = "← Return Home",
}: AdminUnauthorizedCardProps) {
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
      <p
        style={{
          fontSize: "0.95rem",
          color: "var(--muted-foreground)",
          lineHeight: 1.6,
          marginBottom: "1.5rem",
        }}
      >
        Your account (<strong>{yvUserId}</strong>) does not have the required permissions.
        The <code>{routeLabel}</code> route is restricted strictly to {requiredRoleLabel}.
      </p>
      <Link
        href={returnHref}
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
        {returnLabel}
      </Link>
    </div>
  );
}

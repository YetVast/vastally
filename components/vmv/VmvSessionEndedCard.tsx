import { ShieldAlert } from "lucide-react";
import {
  getSafeSessionRevokedMessage,
  VMV_ADMIN_SESSION_EXPIRED,
  VMV_ADMIN_SESSION_REPLACED,
} from "@/lib/auth/vmv-admin-session";

interface VmvSessionEndedCardProps {
  reason?: string;
  returnTo?: string;
}

export function VmvSessionEndedCard({
  reason,
  returnTo = "/vmv-admin",
}: VmvSessionEndedCardProps) {
  const heading =
    reason === VMV_ADMIN_SESSION_REPLACED
      ? "Session Replaced"
      : reason === VMV_ADMIN_SESSION_EXPIRED
        ? "Session Expired"
        : "Session Ended";
  const safeReturnTo = returnTo.startsWith("/") ? returnTo : "/vmv-admin";
  const signInHref = `/api/auth/signin?returnTo=${encodeURIComponent(safeReturnTo)}`;

  return (
    <div
      role="alert"
      style={{
        maxWidth: "560px",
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
        <ShieldAlert size={28} aria-hidden="true" />
      </div>

      <h1 style={{ fontSize: "1.5rem", fontWeight: 700, margin: "0 0 0.5rem 0" }}>
        {heading}
      </h1>
      <p
        style={{
          fontSize: "0.95rem",
          color: "var(--muted-foreground)",
          lineHeight: 1.6,
          marginBottom: "1.5rem",
        }}
      >
        {getSafeSessionRevokedMessage(reason)}
      </p>
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a
        href={signInHref}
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
        Sign in with YetVastAuth
      </a>
    </div>
  );
}

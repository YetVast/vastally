import Link from "next/link";
import { ShieldAlert } from "lucide-react";

interface TestEnvironmentBlockedCardProps {
  reason: string;
  databaseLabel: string;
  backHref: string;
}

export function TestEnvironmentBlockedCard({
  reason,
  databaseLabel,
  backHref,
}: TestEnvironmentBlockedCardProps) {
  return (
    <div
      style={{
        maxWidth: "640px",
        margin: "4rem auto",
        backgroundColor: "var(--card)",
        border: "1px solid var(--destructive)",
        borderRadius: "var(--radius-lg)",
        padding: "2.25rem",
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

      <h1 style={{ fontSize: "1.45rem", fontWeight: 700, margin: "0 0 0.65rem 0" }}>
        Test Data Workflow Disabled (Safety Guard)
      </h1>
      <p
        style={{
          fontSize: "0.95rem",
          color: "var(--muted-foreground)",
          lineHeight: 1.6,
          marginBottom: "0.75rem",
        }}
      >
        {reason}
      </p>
      <p style={{ fontSize: "0.85rem", color: "var(--muted-foreground)", marginBottom: "1.5rem" }}>
        Detected target: <code>{databaseLabel}</code>
      </p>
      <Link
        href={backHref}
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
        ← Return to Admin Screen
      </Link>
    </div>
  );
}

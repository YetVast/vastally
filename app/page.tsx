import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import { resolveDefaultLegacyUnit } from "@/lib/vmv/unit-resolver";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ auth_error?: string }>;
}) {
  const [authResolved, { auth_error }, activeUnits] = await Promise.all([
    resolveServerAuthContext(),
    searchParams,
    vmvPlatformService.listPublicActiveUnits(),
  ]);

  const ctx = authResolved.context;
  const user = ctx?.user ?? null;

  const assignedUnits = [];
  if (ctx?.assignedUnitIds.length) {
    for (const unitId of ctx.assignedUnitIds) {
      const match = activeUnits.find((u) => u.unitId === unitId);
      if (match) {
        assignedUnits.push(match);
      } else if (unitId === DEFAULT_LEGACY_UNIT_ID) {
        const legacy = await resolveDefaultLegacyUnit();
        assignedUnits.push({
          unitId: legacy.unitId,
          slug: legacy.slug,
          name: legacy.name,
          displayName: legacy.displayName,
          description: legacy.description,
          status: legacy.status,
          theme: legacy.theme,
          features: legacy.features,
        });
      }
    }
  }

  return (
    <div style={{ maxWidth: "1020px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "1.75rem" }}>
      {(auth_error || authResolved.sessionRevoked) && (
        <div
          style={{
            padding: "1rem 1.25rem",
            backgroundColor: "rgba(198, 40, 40, 0.1)",
            border: "1px solid var(--destructive)",
            borderRadius: "var(--radius-md)",
            color: "var(--destructive)",
            display: "flex",
            alignItems: "center",
            gap: "0.6rem",
            fontSize: "0.9rem",
          }}
        >
          <AlertCircle size={18} />
          <span>
            {auth_error ||
              "Your previous session was revoked or expired. Please sign in again."}
          </span>
        </div>
      )}

      {/* Hero Section */}
      <section
        style={{
          backgroundColor: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-xl)",
          padding: "2.5rem 2rem",
          boxShadow: "var(--shadow-sm)",
          display: "flex",
          flexDirection: "column",
          gap: "1rem",
        }}
      >
        <div style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", color: "var(--primary)", fontWeight: 700, fontSize: "0.85rem" }}>
          <Sparkles size={16} />
          Yet Vast Solutions · Unified Matrimony Platform
        </div>
        <h1
          style={{
            fontSize: "2.15rem",
            fontWeight: 800,
            letterSpacing: "-0.03em",
            margin: 0,
            color: "var(--foreground)",
          }}
        >
          Welcome to VastMatchesVerse
        </h1>
        <p
          style={{
            fontSize: "1.02rem",
            color: "var(--muted-foreground)",
            maxWidth: "680px",
            margin: 0,
            lineHeight: 1.6,
          }}
        >
          One unified platform hosting independent verified matrimony units for community
          UnitAdmins and Seekers, secured centrally by Yet Vast Auth.
        </p>

        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
          {!user ? (
            <>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/api/auth/signin"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.65rem",
                  padding: "0.75rem 1.4rem",
                  backgroundColor: "var(--primary)",
                  color: "var(--primary-foreground)",
                  borderRadius: "var(--radius-md)",
                  fontSize: "0.95rem",
                  fontWeight: 600,
                  textDecoration: "none",
                }}
              >
                Sign in with Google via Yet Vast
              </a>
            </>
          ) : (
            <Link
              href="/vastalliance"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.5rem",
                padding: "0.75rem 1.35rem",
                backgroundColor: "var(--primary)",
                color: "var(--primary-foreground)",
                borderRadius: "var(--radius-md)",
                fontSize: "0.92rem",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              My Seeker Onboarding
              <ArrowRight size={16} />
            </Link>
          )}

          <Link
            href="/apply"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.5rem",
              padding: "0.75rem 1.35rem",
              backgroundColor: "var(--secondary)",
              color: "var(--primary)",
              border: "1px solid var(--brand-border)",
              borderRadius: "var(--radius-md)",
              fontSize: "0.92rem",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            <PlusCircle size={16} />
            Apply to Launch a Unit
          </Link>

          <Link
            href="/feed"
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "0.75rem 1.25rem",
              backgroundColor: "var(--card)",
              color: "var(--foreground)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
              fontSize: "0.92rem",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            VastAlliance Directory
          </Link>
        </div>
      </section>

      {/* Role Context Cards */}
      {ctx?.platformRole === "VMV_ADMIN" && (
        <section
          style={{
            backgroundColor: "var(--secondary)",
            border: "1px solid var(--brand-border)",
            borderRadius: "var(--radius-lg)",
            padding: "1.15rem 1.4rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "1rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
            <ShieldCheck size={20} color="var(--primary)" />
            <div>
              <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                VMVAdmin Platform Session ({ctx.userId})
              </div>
              <div style={{ fontSize: "0.85rem", color: "var(--muted-foreground)" }}>
                Review pending unit applications, allocate slugs, configure units, and manage
                UnitAdmins.
              </div>
            </div>
          </div>
          <Link
            href="/vmv-admin"
            style={{
              padding: "0.55rem 1.1rem",
              backgroundColor: "var(--primary)",
              color: "var(--primary-foreground)",
              borderRadius: "var(--radius-md)",
              fontWeight: 600,
              fontSize: "0.875rem",
              textDecoration: "none",
            }}
          >
            Open VMVAdmin Console →
          </Link>
        </section>
      )}

      {assignedUnits.length > 0 && (
        <section
          style={{
            backgroundColor: "var(--card)",
            border: "1px solid var(--brand-border)",
            borderRadius: "var(--radius-lg)",
            padding: "1.25rem 1.4rem",
            display: "flex",
            flexDirection: "column",
            gap: "0.85rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 700 }}>
            <UserCheck size={18} color="var(--primary)" />
            <span>Your Assigned UnitAdmin Workspaces</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem" }}>
            {assignedUnits.map((u) => (
              <Link
                key={u.unitId}
                href={`/${encodeURIComponent(u.slug)}/admin`}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.5rem",
                  padding: "0.55rem 1rem",
                  backgroundColor: "var(--secondary)",
                  border: "1px solid var(--brand-border)",
                  borderRadius: "var(--radius-md)",
                  color: "var(--primary)",
                  fontWeight: 600,
                  fontSize: "0.875rem",
                  textDecoration: "none",
                }}
              >
                {u.displayName} (/{u.slug}/admin) →
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Active Registered Matrimony Units */}
      <section style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
          <h2 style={{ fontSize: "1.25rem", fontWeight: 700, margin: 0, display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Building2 size={20} color="var(--primary)" />
            Active Matrimony Units ({activeUnits.length})
          </h2>
          <Link href="/apply" style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--primary)", textDecoration: "underline" }}>
            Submit a Unit Application →
          </Link>
        </div>

        {activeUnits.length === 0 ? (
          <div
            style={{
              backgroundColor: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-lg)",
              padding: "2rem",
              textAlign: "center",
              color: "var(--muted-foreground)",
            }}
          >
            No additional active units are registered yet. VMVAdmin can create or approve units in{" "}
            <code>/vmv-admin</code>, or applicants can submit a new unit request via{" "}
            <Link href="/apply" style={{ color: "var(--primary)", fontWeight: 600 }}>
              /apply
            </Link>
            .
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(290px, 1fr))",
              gap: "1rem",
            }}
          >
            {activeUnits.map((unit) => (
              <div
                key={unit.unitId}
                style={{
                  backgroundColor: "var(--card)",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-lg)",
                  padding: "1.25rem",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: "1rem",
                  boxShadow: "var(--shadow-sm)",
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                    <h3 style={{ margin: 0, fontSize: "1.08rem", fontWeight: 700 }}>
                      {unit.displayName}
                    </h3>
                    <code style={{ fontSize: "0.75rem", color: "var(--muted-foreground)" }}>
                      /{unit.slug}
                    </code>
                  </div>
                  {unit.location && (
                    <div style={{ fontSize: "0.8rem", color: "var(--muted-foreground)", marginTop: "0.25rem" }}>
                      {unit.location}
                    </div>
                  )}
                  {unit.description && (
                    <p style={{ fontSize: "0.875rem", color: "var(--muted-foreground)", margin: "0.6rem 0 0 0", lineHeight: 1.5 }}>
                      {unit.description}
                    </p>
                  )}
                </div>

                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                  <Link
                    href={`/${encodeURIComponent(unit.slug)}`}
                    style={{
                      padding: "0.45rem 0.9rem",
                      backgroundColor: "var(--primary)",
                      color: "var(--primary-foreground)",
                      borderRadius: "var(--radius-md)",
                      fontSize: "0.82rem",
                      fontWeight: 600,
                      textDecoration: "none",
                    }}
                  >
                    Enter Unit →
                  </Link>
                  <Link
                    href={`/${encodeURIComponent(unit.slug)}/feed`}
                    style={{
                      padding: "0.45rem 0.9rem",
                      backgroundColor: "var(--secondary)",
                      color: "var(--foreground)",
                      border: "1px solid var(--border)",
                      borderRadius: "var(--radius-md)",
                      fontSize: "0.82rem",
                      fontWeight: 600,
                      textDecoration: "none",
                    }}
                  >
                    Public Feed
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

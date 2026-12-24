import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicFeedClient } from "@/components/feed/PublicFeedClient";
import { resolveUnitBySlug } from "@/lib/vmv/unit-resolver";

export const dynamic = "force-dynamic";

export default async function UnitFeedPage({
  params,
}: {
  params: Promise<{ unitSlug: string }>;
}) {
  const { unitSlug } = await params;
  const unit = await resolveUnitBySlug(unitSlug);
  if (!unit) {
    notFound();
  }

  if (unit.features.publicFeedEnabled === false) {
    return (
      <div
        style={{
          maxWidth: "560px",
          margin: "4rem auto",
          backgroundColor: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-lg)",
          padding: "2.5rem",
          textAlign: "center",
        }}
      >
        <h1 style={{ fontSize: "1.4rem", fontWeight: 700, marginBottom: "0.75rem" }}>
          Public Directory Disabled
        </h1>
        <p style={{ color: "var(--muted-foreground)", marginBottom: "1.25rem" }}>
          The public verified directory is currently disabled for {unit.displayName}.
        </p>
        <Link
          href={`/${encodeURIComponent(unit.slug)}`}
          style={{ color: "var(--primary)", fontWeight: 600 }}
        >
          ← Return to {unit.displayName}
        </Link>
      </div>
    );
  }

  return (
    <PublicFeedClient
      unitSlug={unit.slug}
      unitDisplayName={unit.displayName}
      apiBasePath={`/api/units/${encodeURIComponent(unit.slug)}`}
    />
  );
}

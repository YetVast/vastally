import Link from "next/link";
import { redirect } from "next/navigation";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import { VmvUnitDetailClient } from "@/components/vmv/VmvUnitDetailClient";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";

export const dynamic = "force-dynamic";

export default async function VmvAdminUnitDetailPage({
  params,
}: {
  params: Promise<{ unitId: string }>;
}) {
  const { unitId } = await params;
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    redirect(`/api/auth/signin?returnTo=${encodeURIComponent(`/vmv-admin/units/${unitId}`)}`);
  }
  if (resolved.context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={resolved.context.userId}
        routeLabel={`/vmv-admin/units/${unitId}`}
      />
    );
  }

  try {
    const detail = await vmvPlatformService.getUnitDetail(resolved.context, unitId);
    return (
      <VmvUnitDetailClient
        initialUnit={detail.unit}
        initialMetrics={detail.metrics}
        initialUnitAdmins={detail.unitAdmins}
        initialLogs={detail.recentLogs}
      />
    );
  } catch {
    return (
      <div
        style={{
          padding: "2rem",
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-lg)",
          textAlign: "center",
        }}
      >
        <h1 style={{ margin: "0 0 0.5rem 0" }}>404 — Unit Not Found</h1>
        <p style={{ color: "var(--muted-foreground)", marginBottom: "1rem" }}>
          No matrimony unit found with ID <code>{unitId}</code>.
        </p>
        <Link href="/vmv-admin/units">← Back to Units</Link>
      </div>
    );
  }
}

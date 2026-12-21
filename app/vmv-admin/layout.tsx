import { redirect } from "next/navigation";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { VmvSessionEndedCard } from "@/components/vmv/VmvSessionEndedCard";
import { resolveServerAuthContext } from "@/lib/auth/context";
import styles from "@/components/vmv/VmvAdmin.module.css";

export const dynamic = "force-dynamic";

export default async function VmvAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const resolved = await resolveServerAuthContext();

  if (!resolved.context) {
    if (resolved.sessionRevoked) {
      return (
        <VmvSessionEndedCard
          reason={resolved.revocationReason}
          returnTo="/vmv-admin"
        />
      );
    }
    redirect("/api/auth/signin?returnTo=/vmv-admin");
  }

  if (resolved.context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={resolved.context.userId}
        routeLabel="/vmv-admin"
      />
    );
  }

  return <div className={styles.pageContainer}>{children}</div>;
}

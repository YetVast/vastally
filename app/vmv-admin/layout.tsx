import { redirect } from "next/navigation";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { VmvAdminNav } from "@/components/vmv/VmvAdminNav";
import styles from "@/components/vmv/VmvAdmin.module.css";

export const dynamic = "force-dynamic";

export default async function VmvAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const resolved = await resolveServerAuthContext();

  if (!resolved.context) {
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

  return (
    <div className={styles.pageContainer}>
      <VmvAdminNav />
      {children}
    </div>
  );
}

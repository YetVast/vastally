import { redirect } from "next/navigation";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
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
    redirect("/api/auth/signin?returnTo=/vmv-admin");
  }

  if (resolved.context.platformRole !== "VMV_ADMIN") {
    return (
      <AdminUnauthorizedCard
        yvUserId={resolved.context.userId}
        requiredRoleLabel="VMVAdmins"
      />
    );
  }

  return <div className={styles.pageContainer}>{children}</div>;
}

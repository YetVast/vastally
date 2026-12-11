import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { adminConfigService } from "@/services/admin-config.service";
import { AddProfileForm } from "@/components/add-profile/AddProfileForm";

export const dynamic = "force-dynamic";

export default async function AddProfilePage() {
  const user = await getSessionUser();

  if (!user) {
    redirect("/?auth_error=Please+sign+in+to+add+a+profile.");
  }

  const publicConfig = await adminConfigService.getPublicConfig();

  return (
    <AddProfileForm
      currentUser={user}
      initialBrideImageUrl={publicConfig.brideSelectionImageUrl}
      initialGroomImageUrl={publicConfig.groomSelectionImageUrl}
      initialAdminContactPhone={publicConfig.adminContactPhone}
      referenceYear={new Date().getFullYear()}
    />
  );
}

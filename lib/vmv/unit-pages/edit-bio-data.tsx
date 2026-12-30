import { redirect } from "next/navigation";
import { FileQuestion } from "lucide-react";
import { AdminUnauthorizedCard } from "@/components/admin/AdminUnauthorizedCard";
import { EditSeekerBiodataClient } from "@/components/biodata/EditSeekerBiodataClient";
import { NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";
import { errorStatus } from "@/lib/errors";
import { openUnitPage } from "@/lib/vmv/unit-page-shell";
import { sanitizeSeekerForClient } from "@/services/profile-ingestion.service";
import { seekerService } from "@/services/seeker.service";

export async function renderUnitEditBioDataPage(options: {
  unitSlug: string;
  seekerUniqueId: string;
  from?: string | null;
}) {
  const page = await openUnitPage({
    unitSlug: options.unitSlug,
    path: (paths) => paths.editBioData(options.seekerUniqueId),
    signedOut: ({ paths }) => redirect(`${paths.home}?auth_error=Please+sign+in+to+edit+bio-data.`),
  });
  if (!page.ok) return page.node;

  const { unit, paths, ctx } = page;
  try {
    const seeker = await seekerService.getSeekerForEdit(options.seekerUniqueId, ctx.user, unit);
    return (
      <EditSeekerBiodataClient
        initialSeeker={sanitizeSeekerForClient(seeker)}
        currentUser={ctx.user}
        unitSlug={unit.slug}
        returnSource={options.from ?? null}
      />
    );
  } catch (error) {
    if (errorStatus(error) === 404) {
      return (
        <NoticeCard
          title="Profile Not Found"
          icon={<FileQuestion aria-hidden="true" />}
          actions={<NoticeLink href={paths.home}>Go to the Start Page</NoticeLink>}
        >
          There is no profile <code>{options.seekerUniqueId}</code> in{" "}
          <strong>{unit.displayName}</strong>. It may have been deleted.
        </NoticeCard>
      );
    }
    if (errorStatus(error) >= 500) throw error;
    return (
      <AdminUnauthorizedCard
        yvUserId={ctx.userId}
        requiredRoleLabel={`its owner and the UnitAdmins of ${unit.displayName}`}
        returnHref={paths.home}
      />
    );
  }
}

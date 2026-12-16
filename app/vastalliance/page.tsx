import { renderUnitOnboardingPage } from "@/lib/vmv/unit-pages";

export const dynamic = "force-dynamic";

export default async function VastAlliancePage() {
  return renderUnitOnboardingPage({ unitSlug: null });
}

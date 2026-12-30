"use client";

import { useState } from "react";
import { AddProfileForm } from "./AddProfileForm";
import { AddProfileModal, type AddProfileModalStep } from "./AddProfileModal";
import type { VastSessionUser } from "@/types/user";

interface AddProfilePageClientProps {
  currentUser: VastSessionUser;
  initialBrideImageUrl?: string | null;
  initialGroomImageUrl?: string | null;
  initialAdminContactPhone?: string | null;
  unitSlug: string;
  isPrivateMode?: boolean;
  initialMethod?: string | null;
}

function mapMethodToStep(method?: string | null): AddProfileModalStep {
  const norm = (method || "").trim().toLowerCase();
  if (norm === "paste") return "paste";
  if (norm === "single-file" || norm === "file") return "single-file";
  if (norm === "bulk") return "bulk";
  // Whoever goes back from the form sees the other ways to add one profile.
  if (norm === "single" || norm === "manual") return "single";
  return "root";
}

export function AddProfilePageClient({
  currentUser,
  initialBrideImageUrl = null,
  initialGroomImageUrl = null,
  initialAdminContactPhone = null,
  unitSlug,
  isPrivateMode = false,
  initialMethod = null,
}: AddProfilePageClientProps) {
  const [showManualForm, setShowManualForm] = useState(
    (initialMethod || "").trim().toLowerCase() === "manual"
  );

  if (showManualForm) {
    return (
      <AddProfileForm
        currentUser={currentUser}
        initialBrideImageUrl={initialBrideImageUrl}
        initialGroomImageUrl={initialGroomImageUrl}
        initialAdminContactPhone={initialAdminContactPhone}
        unitSlug={unitSlug}
        isPrivateMode={isPrivateMode}
        onBack={() => setShowManualForm(false)}
      />
    );
  }

  return (
    <AddProfileModal
      open={true}
      inline={true}
      onClose={() => {}}
      unitSlug={unitSlug}
      initialStep={mapMethodToStep(initialMethod)}
      isPrivateMode={isPrivateMode}
      initialBrideImageUrl={initialBrideImageUrl}
      initialGroomImageUrl={initialGroomImageUrl}
      onSelectManual={() => setShowManualForm(true)}
    />
  );
}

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
  referenceYear?: number;
  unitSlug?: string;
  apiBasePath: string;
  unitBasePath: string;
  addProfileHref: string;
  isPrivateMode?: boolean;
  initialMethod?: string | null;
}

function mapMethodToStep(method?: string | null): AddProfileModalStep {
  const norm = (method || "").trim().toLowerCase();
  if (norm === "paste") return "paste";
  if (norm === "single-file" || norm === "file") return "single-file";
  if (norm === "bulk") return "bulk";
  if (norm === "single") return "single";
  return "root";
}

export function AddProfilePageClient({
  currentUser,
  initialBrideImageUrl = null,
  initialGroomImageUrl = null,
  initialAdminContactPhone = null,
  referenceYear,
  unitSlug,
  apiBasePath,
  unitBasePath,
  addProfileHref,
  isPrivateMode = false,
  initialMethod = null,
}: AddProfilePageClientProps) {
  const [showManualForm, setShowManualForm] = useState(
    (initialMethod || "").trim().toLowerCase() === "manual"
  );

  if (showManualForm) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
        <div style={{ maxWidth: "820px", width: "100%", margin: "0 auto" }}>
          <button
            type="button"
            onClick={() => setShowManualForm(false)}
            style={{
              background: "transparent",
              border: "none",
              padding: "0.25rem 0",
              color: "var(--primary)",
              fontWeight: 700,
              fontSize: "0.85rem",
              cursor: "pointer",
            }}
          >
            ← Back to Add Profile Options
          </button>
        </div>
        <AddProfileForm
          currentUser={currentUser}
          initialBrideImageUrl={initialBrideImageUrl}
          initialGroomImageUrl={initialGroomImageUrl}
          initialAdminContactPhone={initialAdminContactPhone}
          referenceYear={referenceYear}
          unitSlug={unitSlug}
          apiBasePath={apiBasePath}
          unitBasePath={unitBasePath}
          isPrivateMode={isPrivateMode}
        />
      </div>
    );
  }

  return (
    <AddProfileModal
      open={true}
      inline={true}
      onClose={() => {}}
      apiBasePath={apiBasePath}
      unitBasePath={unitBasePath}
      addProfileHref={addProfileHref}
      initialStep={mapMethodToStep(initialMethod)}
      isPrivateMode={isPrivateMode}
      initialBrideImageUrl={initialBrideImageUrl}
      initialGroomImageUrl={initialGroomImageUrl}
      onSelectManual={() => setShowManualForm(true)}
    />
  );
}

"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ShieldCheck,
  User,
} from "lucide-react";
import { BiodataReviewEditor } from "@/components/document/BiodataReviewEditor";
import { isUnitAdminRole } from "@/lib/auth/role-utils";
import { StructuredBiodata } from "@/types/biodata";
import { SeekerRecord } from "@/types/seeker";
import { VastSessionUser } from "@/types/user";

interface EditSeekerBiodataClientProps {
  initialSeeker: SeekerRecord;
  currentUser: VastSessionUser;
  unitSlug?: string;
  apiBasePath?: string;
  dashboardHref?: string;
  homeHref?: string;
}

export function EditSeekerBiodataClient({
  initialSeeker,
  currentUser,
  unitSlug,
  apiBasePath,
  dashboardHref,
  homeHref,
}: EditSeekerBiodataClientProps) {
  const [seeker, setSeeker] = useState<SeekerRecord>(initialSeeker);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState("");
  const [saveError, setSaveError] = useState("");

  const isAdmin = isUnitAdminRole(currentUser.role);
  const resolvedApiBase =
    apiBasePath ?? (unitSlug ? `/api/units/${encodeURIComponent(unitSlug)}` : "/api");
  const resolvedDashboardHref =
    dashboardHref ?? (unitSlug ? `/${unitSlug}/admin` : "/adminDahsboard");
  const resolvedHomeHref = homeHref ?? (unitSlug ? `/${unitSlug}` : "/");

  const handleSaveBiodata = async (reviewedBiodata: StructuredBiodata) => {
    if (isSaving) return;
    setIsSaving(true);
    setSaveError("");
    setSaveSuccess("");

    try {
      const res = await fetch(
        `${resolvedApiBase}/seekers/${encodeURIComponent(seeker.seekerUniqueId)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ biodata: reviewedBiodata }),
        }
      );

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to save bio-data.");
      }

      setSeeker(data.seeker);
      setSaveSuccess("Bio-data saved successfully.");
    } catch (err) {
      setSaveError((err as Error).message || "Unable to save bio-data.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      style={{
        maxWidth: "900px",
        margin: "0 auto",
        display: "flex",
        flexDirection: "column",
        gap: "1.25rem",
      }}
    >
      {/* Top context bar */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.75rem",
          padding: "1rem 1.25rem",
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-xl)",
          boxShadow: "var(--shadow-sm)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.3rem",
                padding: "0.2rem 0.65rem",
                borderRadius: "9999px",
                fontSize: "0.75rem",
                fontWeight: 700,
                background: "var(--secondary)",
                color: "var(--primary)",
                border: "1px solid var(--brand-border)",
              }}
            >
              {isAdmin ? <ShieldCheck size={13} /> : <User size={13} />}
              {seeker.candidateIdentity} Profile
            </span>
            <code
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "0.82rem",
                padding: "0.18rem 0.5rem",
                background: "var(--muted)",
                borderRadius: "var(--radius-sm)",
                color: "var(--foreground)",
                fontWeight: 700,
              }}
            >
              {seeker.seekerUniqueId}
            </code>
          </div>
          <div style={{ fontSize: "0.85rem", color: "var(--muted-foreground)" }}>
            Owner:{" "}
            <strong style={{ color: "var(--foreground)" }}>
              {seeker.ownerEmail || seeker.ownerUserId || "Pending link"}
            </strong>
            {(seeker.creationSource === "ADMIN" || seeker.creationSource === "UNIT_ADMIN") && (
              <>
                {" "}
                · Added by UnitAdmin (<strong>{seeker.createdBy}</strong>)
              </>
            )}
          </div>
        </div>

        <Link
          href={isAdmin ? resolvedDashboardHref : resolvedHomeHref}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.4rem",
            padding: "0.5rem 0.9rem",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--border)",
            background: "var(--card)",
            color: "var(--foreground)",
            fontSize: "0.85rem",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          <ArrowLeft size={15} />
          {isAdmin ? "Back to UnitAdmin Dashboard" : "Back to My Profile"}
        </Link>
      </div>

      {saveSuccess && (
        <div
          role="status"
          style={{
            padding: "0.9rem 1.15rem",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--success)",
            background: "rgba(22, 128, 60, 0.1)",
            color: "var(--success)",
            display: "flex",
            alignItems: "center",
            gap: "0.6rem",
            fontSize: "0.9rem",
            fontWeight: 600,
          }}
        >
          <CheckCircle2 size={18} />
          <span>{saveSuccess}</span>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          style={{
            padding: "0.9rem 1.15rem",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--destructive)",
            background: "rgba(198, 40, 40, 0.08)",
            color: "var(--destructive)",
            display: "flex",
            alignItems: "center",
            gap: "0.6rem",
            fontSize: "0.9rem",
            fontWeight: 600,
          }}
        >
          <AlertCircle size={18} />
          <span>{saveError}</span>
        </div>
      )}

      <BiodataReviewEditor
        initialBiodata={seeker.biodata}
        documentFileName={seeker.seekerUniqueId}
        editorTitle="Edit Bio-Data"
        editorSubtitle={`Profile ID: ${seeker.seekerUniqueId} (${seeker.candidateIdentity}) • Long-press drag handles to reorder, or click a handle to delete.`}
        submitLabel="Save Bio-Data"
        isSubmitting={isSaving}
        onSubmit={handleSaveBiodata}
      />
    </div>
  );
}

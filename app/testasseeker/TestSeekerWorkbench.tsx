"use client";

import { useState } from "react";
import { SeekerOnboarding } from "@/components/seeker/SeekerOnboarding";
import { VastSessionUser } from "@/types/user";
import { Trash2 } from "lucide-react";
import Link from "next/link";

interface TestSeekerWorkbenchProps {
  currentUser: VastSessionUser;
  brideImageUrl: string | null;
  groomImageUrl: string | null;
}

export function TestSeekerWorkbench({
  currentUser,
  brideImageUrl,
  groomImageUrl,
}: TestSeekerWorkbenchProps) {
  const [cleanupMessage, setCleanupMessage] = useState("");
  const [isCleaning, setIsCleaning] = useState(false);

  const handleCleanup = async () => {
    setIsCleaning(true);
    setCleanupMessage("");
    try {
      const res = await fetch("/api/admin/seeker-submissions", { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Cleanup failed");
      }
      setCleanupMessage("All isolated test submissions and test profiles have been cleaned up.");
    } catch (err) {
      setCleanupMessage((err as Error).message);
    } finally {
      setIsCleaning(false);
    }
  };

  return (
    <div style={{ maxWidth: "800px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.75rem",
          padding: "0.75rem 1rem",
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-md)",
        }}
      >
        <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap" }}>
          <Link
            href="/testasadmin"
            style={{
              fontSize: "0.85rem",
              fontWeight: 600,
              color: "var(--primary)",
              textDecoration: "underline",
            }}
          >
            Open /testasadmin →
          </Link>
          <Link
            href="/adminDahsboard"
            style={{
              fontSize: "0.85rem",
              color: "var(--muted-foreground)",
              textDecoration: "underline",
            }}
          >
            Production Admin Dashboard
          </Link>
        </div>

        <button
          type="button"
          onClick={handleCleanup}
          disabled={isCleaning}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.4rem",
            padding: "0.4rem 0.85rem",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--destructive)",
            background: "rgba(198, 40, 40, 0.08)",
            color: "var(--destructive)",
            fontSize: "0.8rem",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <Trash2 size={14} />
          {isCleaning ? "Cleaning..." : "Clean Up Test Data"}
        </button>
      </div>

      {cleanupMessage && (
        <div
          style={{
            padding: "0.65rem 1rem",
            borderRadius: "var(--radius-md)",
            background: "var(--secondary)",
            border: "1px solid var(--brand-border)",
            fontSize: "0.85rem",
            color: "var(--foreground)",
          }}
        >
          {cleanupMessage}
        </div>
      )}

      <SeekerOnboarding
        currentUser={currentUser}
        brideImageUrl={brideImageUrl}
        groomImageUrl={groomImageUrl}
        isTestMode={true}
      />
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { ProfileRecord } from "@/types/profile";
import { DocumentSubmissionRecord } from "@/types/submission";
import { VastSessionUser } from "@/types/user";
import { DocumentExtractionResult } from "@/types/document";
import { StructuredBiodata } from "@/types/biodata";
import { UserNotification } from "@/types/notification";
import { parseBiodata } from "@/lib/document-processing/parsing/biodataParser";
import { DocumentUploader } from "@/components/document/DocumentUploader";
import { BiodataReviewEditor } from "@/components/document/BiodataReviewEditor";
import { ProfileForm } from "@/components/profile/ProfileForm";
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Clock,
  Edit3,
  FileCheck,
  FileUp,
  Sparkles,
} from "lucide-react";

interface ProfileWorkflowContainerProps {
  currentUser: VastSessionUser;
  initialProfile: ProfileRecord | null;
  initialSubmissions: DocumentSubmissionRecord[];
  apiBasePath?: string;
}

// Automated document extraction is paused for the current VastMatchesVerse release.
// Extraction code under lib/document-processing and DocumentUploader is preserved for future phases.
const DOCUMENT_EXTRACTION_PAUSED = true;

export function ProfileWorkflowContainer({
  currentUser,
  initialProfile,
  initialSubmissions,
  apiBasePath = "/api",
}: ProfileWorkflowContainerProps) {
  const [mode, setMode] = useState<"upload" | "manual">(
    DOCUMENT_EXTRACTION_PAUSED || initialProfile ? "manual" : "upload"
  );
  const [extractedBiodata, setExtractedBiodata] = useState<StructuredBiodata | null>(null);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionSuccess, setSubmissionSuccess] = useState<string | null>(null);
  const [submissions, setSubmissions] = useState<DocumentSubmissionRecord[]>(initialSubmissions);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    async function loadNotifications() {
      try {
        const res = await fetch(`${apiBasePath}/notifications`);
        if (res.ok) {
          const data = await res.json();
          setNotifications(data.notifications || []);
        }
      } catch (err) {
        console.warn("Failed to load user notifications:", err);
      }
    }
    loadNotifications();
  }, [apiBasePath]);

  const pendingSubmission = submissions.find((s) => s.status === "PENDING_REVIEW");

  const handleExtractionComplete = (result: DocumentExtractionResult, file: File) => {
    setUploadedFile(file);
    setErrorMsg("");

    // Deterministic parsing
    const parsed = parseBiodata(result.extractedText);
    setExtractedBiodata(parsed);
  };

  const handleBiodataSubmit = async (reviewedBiodata: StructuredBiodata) => {
    if (!uploadedFile) return;

    setIsSubmitting(true);
    setErrorMsg("");

    try {
      // 1. Upload private source document
      const formData = new FormData();
      formData.append("file", uploadedFile);

      const uploadRes = await fetch(`${apiBasePath}/upload`, {
        method: "POST",
        body: formData,
      });

      if (!uploadRes.ok) {
        const upErr = await uploadRes.json();
        throw new Error(upErr.error || "Failed to upload source document.");
      }

      const uploadData = await uploadRes.json();
      const { storagePath, fileSize, mimeType } = uploadData;

      // 2. Submit authoritative biodata
      const subRes = await fetch(`${apiBasePath}/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentFileName: uploadedFile.name,
          documentFileSize: fileSize,
          documentMimeType: mimeType,
          documentStoragePath: storagePath,
          biodata: reviewedBiodata,
        }),
      });

      if (!subRes.ok) {
        const subErr = await subRes.json();
        throw new Error(subErr.error || "Failed to submit biodata.");
      }

      const subData = await subRes.json();
      setSubmissions((prev) => [subData.submission, ...prev]);
      setSubmissionSuccess(
        `Biodata for "${reviewedBiodata.fullName}" has been submitted successfully for administrative review. An administrator has been notified. Upon approval, your profile will be published to the public directory.`
      );
      setExtractedBiodata(null);
      setUploadedFile(null);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      {/* User Status Notifications */}
      {notifications
        .filter((n) => !n.isRead)
        .map((notif) => (
          <div
            key={notif.id}
            style={{
              backgroundColor:
                notif.status === "APPROVED"
                  ? "rgba(52, 168, 83, 0.12)"
                  : "rgba(198, 40, 40, 0.1)",
              border: `1px solid ${
                notif.status === "APPROVED" ? "#1e8e3e" : "var(--destructive)"
              }`,
              borderRadius: "var(--radius-md)",
              padding: "1rem 1.25rem",
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: "0.75rem",
              color: notif.status === "APPROVED" ? "#1e8e3e" : "var(--destructive)",
              fontSize: "0.9rem",
            }}
          >
            <div style={{ display: "flex", gap: "0.75rem", alignItems: "flex-start" }}>
              <Bell size={18} style={{ marginTop: "2px", flexShrink: 0 }} />
              <div>
                <strong>{notif.title}</strong>
                <div>{notif.message}</div>
                {notif.remarks && (
                  <div style={{ marginTop: "0.25rem", fontSize: "0.85rem", fontStyle: "italic" }}>
                    Review Remarks: {notif.remarks}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await fetch(`${apiBasePath}/notifications`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ notificationId: notif.id }),
                  });
                  setNotifications((prev) =>
                    prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n))
                  );
                } catch {
                  // dismiss locally
                  setNotifications((prev) =>
                    prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n))
                  );
                }
              }}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                color: "inherit",
                fontSize: "0.8rem",
                textDecoration: "underline",
                flexShrink: 0,
              }}
            >
              Dismiss
            </button>
          </div>
        ))}

      {/* Pending Submission Notice Banner */}
      {pendingSubmission && (
        <div
          style={{
            backgroundColor: "rgba(249, 171, 0, 0.12)",
            border: "1px solid #b06000",
            borderRadius: "var(--radius-md)",
            padding: "1rem 1.25rem",
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
            color: "#7b4300",
            fontSize: "0.9rem",
          }}
        >
          <Clock size={20} />
          <div>
            <strong>Document Submission Under Review:</strong> Biodata for{" "}
            <strong>{pendingSubmission.biodata.fullName}</strong> ({pendingSubmission.submissionId})
            was submitted on {new Date(pendingSubmission.submittedAt).toLocaleDateString()} and is
            awaiting administrator approval.
          </div>
        </div>
      )}

      {/* Submission Success Alert */}
      {submissionSuccess && (
        <div
          style={{
            backgroundColor: "rgba(52, 168, 83, 0.12)",
            border: "1px solid #1e8e3e",
            borderRadius: "var(--radius-md)",
            padding: "1rem 1.25rem",
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
            color: "#1e8e3e",
            fontSize: "0.9rem",
          }}
        >
          <CheckCircle2 size={20} />
          <div>{submissionSuccess}</div>
        </div>
      )}

      {errorMsg && (
        <div
          style={{
            backgroundColor: "rgba(198, 40, 40, 0.1)",
            border: "1px solid var(--destructive)",
            borderRadius: "var(--radius-md)",
            padding: "1rem 1.25rem",
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
            color: "var(--destructive)",
            fontSize: "0.9rem",
          }}
        >
          <AlertCircle size={20} />
          <div>{errorMsg}</div>
        </div>
      )}

      {/* Mode Switcher Tabs (automated extraction is paused in this phase) */}
      {!DOCUMENT_EXTRACTION_PAUSED && (
        <div
          style={{
            display: "flex",
            gap: "0.5rem",
            borderBottom: "1px solid var(--border)",
            paddingBottom: "0.5rem",
          }}
        >
          <button
            type="button"
            style={{
              padding: "0.6rem 1.25rem",
              background: "none",
              border: "none",
              borderBottom: mode === "upload" ? "2px solid var(--primary)" : "2px solid transparent",
              color: mode === "upload" ? "var(--primary)" : "var(--muted-foreground)",
              fontSize: "0.95rem",
              fontWeight: 600,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
            }}
            onClick={() => {
              setMode("upload");
              setSubmissionSuccess(null);
            }}
          >
            <FileUp size={16} />
            Upload Document (PDF / Image)
          </button>

          <button
            type="button"
            style={{
              padding: "0.6rem 1.25rem",
              background: "none",
              border: "none",
              borderBottom: mode === "manual" ? "2px solid var(--primary)" : "2px solid transparent",
              color: mode === "manual" ? "var(--primary)" : "var(--muted-foreground)",
              fontSize: "0.95rem",
              fontWeight: 600,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
            }}
            onClick={() => {
              setMode("manual");
              setSubmissionSuccess(null);
            }}
          >
            <Edit3 size={16} />
            Manual Form Entry
          </button>
        </div>
      )}

      {/* Document Upload & Extraction Workflow */}
      {!DOCUMENT_EXTRACTION_PAUSED && mode === "upload" && (
        <div>
          {!extractedBiodata ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
              <div
                style={{
                  backgroundColor: "var(--secondary)",
                  border: "1px solid var(--brand-border)",
                  borderRadius: "var(--radius-md)",
                  padding: "1rem 1.25rem",
                  fontSize: "0.9rem",
                  lineHeight: 1.5,
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "0.75rem",
                }}
              >
                <Sparkles size={20} color="var(--primary)" style={{ flexShrink: 0, marginTop: "2px" }} />
                <div>
                  <strong>Automated Document Extraction:</strong> Upload your existing biodata as a
                  PDF or image. Our deterministic processing engine will extract your personal
                  details, education qualifications, and employment history for review.
                </div>
              </div>

              <DocumentUploader
                onExtractionComplete={handleExtractionComplete}
                onReset={() => {
                  setExtractedBiodata(null);
                  setUploadedFile(null);
                }}
              />
            </div>
          ) : (
            <BiodataReviewEditor
              initialBiodata={extractedBiodata}
              documentFileName={uploadedFile?.name || "Uploaded Document"}
              isSubmitting={isSubmitting}
              onSubmit={handleBiodataSubmit}
              onCancel={() => {
                setExtractedBiodata(null);
                setUploadedFile(null);
              }}
            />
          )}
        </div>
      )}

      {/* Manual Profile Form */}
      {mode === "manual" && (
        <ProfileForm
          currentUser={currentUser}
          initialProfile={initialProfile}
          apiBasePath={apiBasePath}
        />
      )}
    </div>
  );
}

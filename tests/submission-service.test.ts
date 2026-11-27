import { beforeEach, describe, expect, it } from "vitest";
import { submissionService } from "@/services/submission.service";
import { notificationService } from "@/services/notification.service";
import {
  setNotificationStoreForTesting,
  setProfileStoreForTesting,
  setSubmissionStoreForTesting,
  getProfileStore,
} from "@/lib/db";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySubmissionStore } from "@/lib/db/in-memory-submission-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { VastSessionUser } from "@/types/user";
import { StructuredBiodata } from "@/types/biodata";

describe("SubmissionService, Admin Approval & Public Feed Projection", () => {
  let profileStore: InMemoryProfileStore;
  let submissionStore: InMemorySubmissionStore;
  let notificationStore: InMemoryNotificationStore;

  const seeker1: VastSessionUser = {
    yvUserId: "seeker1",
    role: "MATCH_SEEKER",
    displayName: "Karan Patel",
    email: "karan@example.com",
    provider: "google",
    authenticatedAt: "2026-11-26T12:00:00Z",
  };

  const seeker2: VastSessionUser = {
    yvUserId: "seeker2",
    role: "MATCH_SEEKER",
    displayName: "Neha Sharma",
    email: "neha@example.com",
    provider: "google",
    authenticatedAt: "2026-11-26T12:00:00Z",
  };

  const admin: VastSessionUser = {
    yvUserId: "admin_yv",
    role: "ADMIN",
    displayName: "Admin Yagnik",
    email: "admin@example.com",
    provider: "google",
    authenticatedAt: "2026-11-26T12:00:00Z",
  };

  const validBiodata: StructuredBiodata = {
    fullName: "Karan Patel",
    candidateNames: ["Karan Patel"],
    personalInfo: {
      fullName: "Karan Patel",
      dateOfBirth: "1995-04-12",
      gender: "Male",
      location: "Ahmedabad, Gujarat",
      phone: "+919876543210",
      email: "karan.private@example.com",
      religion: "Hindu",
    },
    education: [
      {
        id: "edu-1",
        qualification: "B.Tech",
        specialization: "Computer Science",
        institution: "Nirma University",
        graduationYear: "2017",
      },
    ],
    employment: [
      {
        id: "emp-1",
        designation: "Lead Engineer",
        employer: "TechCorp Global",
      },
    ],
    provenance: {},
    rawExtractedText: "Raw biodata text",
  };

  beforeEach(() => {
    profileStore = new InMemoryProfileStore();
    submissionStore = new InMemorySubmissionStore();
    notificationStore = new InMemoryNotificationStore();

    setProfileStoreForTesting(profileStore);
    setSubmissionStoreForTesting(submissionStore);
    setNotificationStoreForTesting(notificationStore);
  });

  it("submits structured biodata and generates an admin notification", async () => {
    const sub = await submissionService.createSubmission(seeker1, {
      documentFileName: "karan_biodata.pdf",
      documentFileSize: 102400,
      documentMimeType: "application/pdf",
      documentStoragePath: "private/karan_123.pdf",
      biodata: validBiodata,
    });

    expect(sub.submissionId).toMatch(/^SUB_/);
    expect(sub.status).toBe("PENDING_REVIEW");
    expect(sub.userId).toBe("seeker1");
    expect(sub.biodata.fullName).toBe("Karan Patel");

    // Notification created
    const notifs = await notificationService.listAdminNotifications(admin);
    expect(notifs).toHaveLength(1);
    expect(notifs[0].submissionId).toBe(sub.submissionId);
    expect(notifs[0].subjectName).toBe("Karan Patel");
    expect(notifs[0].isRead).toBe(false);
  });

  it("prevents duplicate pending submissions for the same Match Seeker", async () => {
    await submissionService.createSubmission(seeker1, {
      documentFileName: "karan1.pdf",
      documentFileSize: 50000,
      documentMimeType: "application/pdf",
      documentStoragePath: "private/karan1.pdf",
      biodata: validBiodata,
    });

    // 2nd attempt while 1st is still PENDING_REVIEW must fail
    await expect(
      submissionService.createSubmission(seeker1, {
        documentFileName: "karan2.pdf",
        documentFileSize: 60000,
        documentMimeType: "application/pdf",
        documentStoragePath: "private/karan2.pdf",
        biodata: validBiodata,
      })
    ).rejects.toThrow(/already have a pending biodata submission/i);
  });

  it("enforces submission privacy: Match Seeker cannot read another user's submission", async () => {
    const sub = await submissionService.createSubmission(seeker1, {
      documentFileName: "karan.pdf",
      documentFileSize: 50000,
      documentMimeType: "application/pdf",
      documentStoragePath: "private/karan.pdf",
      biodata: validBiodata,
    });

    // Seeker 1 can read own submission
    const readBySelf = await submissionService.getSubmissionById(sub.submissionId, seeker1);
    expect(readBySelf.submissionId).toBe(sub.submissionId);

    // Seeker 2 is forbidden
    await expect(
      submissionService.getSubmissionById(sub.submissionId, seeker2)
    ).rejects.toThrow(/Forbidden/i);

    // Admin can read
    const readByAdmin = await submissionService.getSubmissionById(sub.submissionId, admin);
    expect(readByAdmin.submissionId).toBe(sub.submissionId);
  });

  it("admin approval projects profile into public feed and strips sensitive contact info", async () => {
    const sub = await submissionService.createSubmission(seeker1, {
      documentFileName: "karan.pdf",
      documentFileSize: 50000,
      documentMimeType: "application/pdf",
      documentStoragePath: "private/karan.pdf",
      biodata: validBiodata,
    });

    // Before approval: public feed is empty
    const feedBefore = await profileStore.listPublicProfiles({});
    expect(feedBefore.profiles).toHaveLength(0);

    // Admin approves submission
    const approvedSub = await submissionService.reviewSubmission(sub.submissionId, admin, {
      action: "APPROVE",
      remarks: "Document verified and approved.",
    });

    expect(approvedSub.status).toBe("APPROVED");
    expect(approvedSub.reviewedBy).toBe("Admin Yagnik");
    expect(approvedSub.profileId).toBeDefined();

    // After approval: public feed contains the approved profile
    const feedAfter = await profileStore.listPublicProfiles({});
    expect(feedAfter.profiles).toHaveLength(1);
    const pub = feedAfter.profiles[0];
    expect(pub.name).toBe("Karan Patel");
    expect(pub.tags).toContain("Verified by Admin");

    // Sensitive contact information MUST be stripped from public projection
    const labels = pub.details.map((d) => d.label.toLowerCase());
    expect(labels).not.toContain("phone");
    expect(labels).not.toContain("email");
    expect(labels).not.toContain("document url");
    expect(labels).not.toContain("storage path");

    // Non-sensitive details are preserved
    expect(labels).toContain("occupation");
    expect(labels).toContain("education");
    expect(labels).toContain("location");
  });

  it("admin rejection keeps submission private and does not publish to feed", async () => {
    const sub = await submissionService.createSubmission(seeker1, {
      documentFileName: "karan.pdf",
      documentFileSize: 50000,
      documentMimeType: "application/pdf",
      documentStoragePath: "private/karan.pdf",
      biodata: validBiodata,
    });

    const rejectedSub = await submissionService.reviewSubmission(sub.submissionId, admin, {
      action: "REJECT",
      remarks: "Illegible document scan.",
    });

    expect(rejectedSub.status).toBe("REJECTED");
    expect(rejectedSub.reviewRemarks).toBe("Illegible document scan.");

    // Public feed remains empty
    const feed = await profileStore.listPublicProfiles({});
    expect(feed.profiles).toHaveLength(0);

    // Profile record was not created
    const profile = await profileStore.getActiveProfileByUserId("seeker1");
    expect(profile).toBeNull();
  });

  it("delivers user status notification upon admin approval and rejection", async () => {
    // 1. Submit
    const sub = await submissionService.createSubmission(seeker1, {
      documentFileName: "karan.pdf",
      documentFileSize: 50000,
      documentMimeType: "application/pdf",
      documentStoragePath: "private/karan.pdf",
      biodata: validBiodata,
    });

    // 2. Admin approves
    await submissionService.reviewSubmission(sub.submissionId, admin, {
      action: "APPROVE",
      remarks: "All credentials verified.",
    });

    // Submitter receives approval notification
    const userNotifs = await notificationService.listUserNotifications(seeker1);
    expect(userNotifs).toHaveLength(1);
    expect(userNotifs[0].status).toBe("APPROVED");
    expect(userNotifs[0].title).toBe("Biodata Submission Approved");
    expect(userNotifs[0].message).toContain("Karan Patel");
    expect(userNotifs[0].remarks).toBe("All credentials verified.");
    expect(userNotifs[0].isRead).toBe(false);

    // Other user cannot see seeker1's notification
    const seeker2Notifs = await notificationService.listUserNotifications(seeker2);
    expect(seeker2Notifs).toHaveLength(0);

    // 3. Mark notification as read
    await notificationService.markUserNotificationAsRead(seeker1, userNotifs[0].id);
    const updatedNotifs = await notificationService.listUserNotifications(seeker1);
    expect(updatedNotifs[0].isRead).toBe(true);

    // 4. Test rejection notification
    const sub2 = await submissionService.createSubmission(seeker2, {
      documentFileName: "neha.pdf",
      documentFileSize: 40000,
      documentMimeType: "application/pdf",
      documentStoragePath: "private/neha.pdf",
      biodata: {
        ...validBiodata,
        fullName: "Neha Sharma",
      },
    });

    await submissionService.reviewSubmission(sub2.submissionId, admin, {
      action: "REJECT",
      remarks: "Photo is blurry. Please re-upload.",
    });

    const seeker2Updated = await notificationService.listUserNotifications(seeker2);
    expect(seeker2Updated).toHaveLength(1);
    expect(seeker2Updated[0].status).toBe("REJECTED");
    expect(seeker2Updated[0].remarks).toBe("Photo is blurry. Please re-upload.");
    expect(seeker2Updated[0].isRead).toBe(false);
  });

  it("preserves phone, email and age in profile record while excluding them from public feed projection", async () => {
    const biodataWithContacts: StructuredBiodata = {
      ...validBiodata,
      personalInfo: {
        ...validBiodata.personalInfo,
        age: "29",
        phone: "+91 98765 43210",
        email: "karan.private@vastalliance.org",
      },
    };

    const sub = await submissionService.createSubmission(seeker1, {
      documentFileName: "karan_full.pdf",
      documentFileSize: 60000,
      documentMimeType: "application/pdf",
      documentStoragePath: "private/karan_full.pdf",
      biodata: biodataWithContacts,
    });

    await submissionService.reviewSubmission(sub.submissionId, admin, {
      action: "APPROVE",
    });

    // Stored profile in internal store preserves phone, email and age
    const profile = await profileStore.getActiveProfileByUserId("seeker1");
    expect(profile).not.toBeNull();
    const detailMap = new Map((profile!.details || []).map((d) => [d.label, d.value]));
    expect(detailMap.get("Phone")).toBe("+91 98765 43210");
    expect(detailMap.get("Email")).toBe("karan.private@vastalliance.org");
    expect(detailMap.get("Age")).toBe("29");

    // Public feed strips Phone and Email
    const feed = await profileStore.listPublicProfiles({});
    expect(feed.profiles).toHaveLength(1);
    const pubLabels = feed.profiles[0].details.map((d) => d.label.toLowerCase());
    expect(pubLabels).not.toContain("phone");
    expect(pubLabels).not.toContain("email");
    expect(pubLabels).toContain("age");
  });

  it("verifies LocalPrivateDocumentStorage persistence, metadata, and traversal prevention", async () => {
    const { LocalPrivateDocumentStorage } = await import("@/lib/storage");
    const os = await import("os");
    const path = await import("path");
    const fs = await import("fs/promises");

    const tmpDir = path.join(os.tmpdir(), `vastally_storage_test_${Date.now()}`);
    const storage = new LocalPrivateDocumentStorage(tmpDir);

    try {
      const fileBuffer = Buffer.from("Secret confidential biodata document");
      const storageKey = await storage.saveDocument(fileBuffer, "original_biodata.pdf", "application/pdf", "user_123");

      expect(storageKey).toBeDefined();
      expect(storageKey).toContain("user_123");
      expect(storageKey).toContain(".pdf");

      // Retrieve
      const doc = await storage.getDocument(storageKey);
      expect(doc).not.toBeNull();
      expect(doc!.buffer.toString("utf-8")).toBe("Secret confidential biodata document");
      expect(doc!.mimeType).toBe("application/pdf");
      expect(doc!.fileName).toBe("original_biodata.pdf");

      // Path traversal prevention: safe basename is used
      const traversalDoc = await storage.getDocument(`../../${storageKey}`);
      expect(traversalDoc).not.toBeNull();
      expect(traversalDoc!.buffer.toString("utf-8")).toBe("Secret confidential biodata document");

      // Non-existent document returns null
      const notFound = await storage.getDocument("non_existent_key.bin");
      expect(notFound).toBeNull();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => { });
    }
  });

  it("preserves all parsed John Smith biodata fields through submission and approval while protecting private contact fields on public feed", async () => {
    const { parseBiodata } = await import("@/lib/document-processing/parsing/biodataParser");
    const { SAMPLE_JOHN_SMITH_BIODATA } = await import("./fixtures/sampleBiodata");

    const parsed = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);
    expect(parsed.fullName).toBe("John Smith");

    const sub = await submissionService.createSubmission(seeker1, {
      documentFileName: "john_smith_biodata.png",
      documentFileSize: 185000,
      documentMimeType: "image/png",
      documentStoragePath: "private/john_smith_biodata.png",
      biodata: parsed,
    });

    const approved = await submissionService.reviewSubmission(sub.submissionId, admin, {
      action: "APPROVE",
      remarks: "All fields verified",
    });

    expect(approved.status).toBe("APPROVED");

    const storedProfile = await profileStore.getActiveProfileByUserId("seeker1");
    expect(storedProfile).not.toBeNull();
    const storedMap = new Map((storedProfile!.details || []).map((d) => [d.label, d.value]));
    const contactNumbers = (storedProfile!.details || [])
      .filter((d) => d.label === "Contact No")
      .map((d) => d.value);

    expect(storedProfile!.name).toBe("John Smith");
    expect(contactNumbers).toEqual(["+10911922933", "+17611711811"]);
    expect(storedMap.get("Address")).toBe("Pentagon, Washington DC, USA");
    expect(storedMap.get("Birth Date and Time")).toBe("27 July 1997, 10:43 PM");
    expect(storedMap.get("Birthplace")).toBe("Kuala Lumpur, Malaysia");
    expect(storedMap.get("Religion/Caste")).toBe("Hindu/Kapu");
    expect(storedMap.get("Occupation")).toBe("Software Engineer - Team Lead");
    expect(storedMap.get("Company")).toBe("MayTech India Private Limited");
    expect(storedMap.get("Work Location")).toBe("Hyderabad");
    expect(storedMap.get("Salary")).toBe("27 Lakh/Annum");
    expect(storedMap.get("Father's Name")).toBe("Jack Daniels");
    expect(storedMap.get("Mother's Occupation")).toBe("Hollywood Actress");
    expect(storedMap.get("Brother's Occupation")).toBe("FDI");
    expect(storedMap.get("Rashi")).toBe("Midhuna/Gemini");
    expect(storedMap.get("Star")).toBe("Jaista");
    expect(storedMap.get("Gothram")).toBe("Paidipalla");

    const publicFeed = await profileStore.listPublicProfiles({});
    expect(publicFeed.profiles).toHaveLength(1);
    const pub = publicFeed.profiles[0];
    const pubMap = new Map(pub.details.map((d) => [d.label, d.value]));

    // Sensitive contact info stripped from public feed (including preserved "Contact No" & "Address")
    expect(pubMap.has("Contact No")).toBe(false);
    expect(pubMap.has("Phone")).toBe(false);
    expect(pubMap.has("Address")).toBe(false);
    expect(pubMap.has("Email")).toBe(false);

    // Non-sensitive extracted info published cleanly in saved sortOrder
    expect(pubMap.get("Occupation")).toBe("Software Engineer - Team Lead");
    expect(pubMap.get("Company")).toBe("MayTech India Private Limited");
    expect(pubMap.get("Work Location")).toBe("Hyderabad");
    expect(pubMap.get("Father's Name")).toBe("Jack Daniels");
    expect(pubMap.get("Rashi")).toBe("Midhuna/Gemini");
    expect(pubMap.get("Religion/Caste")).toBe("Hindu/Kapu");

    // Verify customized sortOrder persists through submission -> approval -> public profile
    const reorderedParsed = {
      ...parsed,
      candidateDetails: [...(parsed.candidateDetails || [])].reverse().map((c, idx) => ({
        ...c,
        sortOrder: idx + 1,
      })),
      familyDetails: [...(parsed.familyDetails || [])].reverse().map((f, idx) => ({
        ...f,
        sortOrder: idx + 1,
      })),
    };
    const sub2 = await submissionService.createSubmission(seeker2, {
      documentFileName: "reordered.png",
      documentFileSize: 100000,
      documentMimeType: "image/png",
      documentStoragePath: "private/reordered.png",
      biodata: reorderedParsed,
    });
    const approved2 = await submissionService.reviewSubmission(sub2.submissionId, admin, {
      action: "APPROVE",
    });
    const feed2 = await profileStore.listPublicProfiles({ search: "John Smith" });
    const reorderedPub = feed2.profiles.find((p) => p.profileId === approved2.profileId);
    expect(reorderedPub).toBeDefined();
    expect(reorderedPub!.details[0].label).toBe("Religion/Caste");
    const pubFamilyLabels = reorderedPub!.details
      .filter((d) => d.section === "family")
      .map((d) => d.label);
    expect(pubFamilyLabels[0]).toBe("Brother's Occupation");
  });
});

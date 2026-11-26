export interface AdminNotification {
  id: string;
  submissionId: string;
  subjectName: string;
  submittingUserId: string;
  submittingUserDisplay: string;
  submissionDate: string;
  isRead: boolean;
  createdAt: string;
  navLink: string;
}

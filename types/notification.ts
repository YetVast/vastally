export interface AdminNotification {
  id: string;
  submissionId: string;
  subjectName: string;
  submittingUserId: string;
  submittingUserDisplay: string;
  submissionDate: string;
  preference?: string;
  isRead: boolean;
  createdAt: string;
  navLink: string;
}

export interface UserNotification {
  id: string;
  userId: string;
  submissionId: string;
  title: string;
  message: string;
  status: "APPROVED" | "REJECTED";
  remarks?: string;
  profileId?: string;
  isRead: boolean;
  createdAt: string;
}


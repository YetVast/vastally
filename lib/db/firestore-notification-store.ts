import { AdminNotification, UserNotification } from "@/types/notification";
import { INotificationStore } from "./notification-types";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

export class FirestoreNotificationStore implements INotificationStore {
  private db: FirebaseFirestore.Firestore;
  private collectionName = "admin_notifications";
  private userCollectionName = "user_notifications";

  constructor() {
    if (!getApps().length) {
      const projectId = process.env.FIREBASE_PROJECT_ID;
      const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
      const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

      if (projectId && clientEmail && privateKey) {
        initializeApp({
          credential: cert({
            projectId,
            clientEmail,
            privateKey,
          }),
        });
      } else {
        initializeApp();
      }
    }
    this.db = getFirestore();
  }

  async saveNotification(notification: AdminNotification): Promise<void> {
    const docRef = this.db.collection(this.collectionName).doc(notification.id);
    await docRef.set(notification);
  }

  async listNotifications(limit = 50): Promise<AdminNotification[]> {
    const snap = await this.db
      .collection(this.collectionName)
      .orderBy("createdAt", "desc")
      .limit(limit)
      .get();

    return snap.docs.map((d) => d.data() as AdminNotification);
  }

  async markAsRead(notificationId: string): Promise<void> {
    const docRef = this.db.collection(this.collectionName).doc(notificationId);
    await docRef.update({ isRead: true });
  }

  async hasNotificationForSubmission(submissionId: string): Promise<boolean> {
    const snap = await this.db
      .collection(this.collectionName)
      .where("submissionId", "==", submissionId)
      .limit(1)
      .get();

    return !snap.empty;
  }

  async saveUserNotification(notification: UserNotification): Promise<void> {
    const docRef = this.db.collection(this.userCollectionName).doc(notification.id);
    await docRef.set(notification);
  }

  async listUserNotifications(userId: string, limit = 50): Promise<UserNotification[]> {
    const snap = await this.db
      .collection(this.userCollectionName)
      .where("userId", "==", userId)
      .orderBy("createdAt", "desc")
      .limit(limit)
      .get();

    return snap.docs.map((d) => d.data() as UserNotification);
  }

  async markUserNotificationAsRead(userId: string, notificationId: string): Promise<void> {
    const docRef = this.db.collection(this.userCollectionName).doc(notificationId);
    const snap = await docRef.get();
    if (snap.exists && snap.data()?.userId === userId) {
      await docRef.update({ isRead: true });
    }
  }

  async deleteAdminNotificationById(notificationId: string): Promise<void> {
    await this.db.collection(this.collectionName).doc(notificationId).delete();
  }

  async deleteUserNotificationById(notificationId: string): Promise<void> {
    await this.db.collection(this.userCollectionName).doc(notificationId).delete();
  }
}


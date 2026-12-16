import { AdminNotification, UserNotification } from "@/types/notification";
import { INotificationStore } from "./notification-types";
import { getDefaultFirestore } from "./firebase-registry";
import type { FirestoreStoreScopeOptions } from "./firestore-store";

export class FirestoreNotificationStore implements INotificationStore {
  private db: FirebaseFirestore.Firestore;
  private collectionName: string;
  private userCollectionName: string;

  constructor(scope?: FirestoreStoreScopeOptions) {
    this.db = scope?.db ?? getDefaultFirestore();
    const prefix = scope?.collectionPrefix ?? "";
    this.collectionName = `${prefix}admin_notifications`;
    this.userCollectionName = `${prefix}user_notifications`;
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


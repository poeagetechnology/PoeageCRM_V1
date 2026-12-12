import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDocs,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuthStore } from "@/hooks/useAuthStore";
import type { UserRole } from "@/types";

export interface WorkspaceChatMember {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  department?: string;
}

export interface ChatMessageRecord {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  priority?: "urgent";
  /** Null for a moment while a message is still being sent. */
  createdAt: Date | null;
}

export type ChatStatus = "open" | "closed" | "follow-up";

export interface ChatSummary {
  id: string;
  participantIds: string[];
  lastMessage: string;
  lastSenderId?: string;
  lastMessageAt: Date | null;
  unread: number;
  status: ChatStatus;
  tags: string[];
  starred: boolean;
}

function session() {
  const user = useAuthStore.getState().user;
  if (!user?.workspaceId) throw new Error("Your account is not connected to a workspace.");
  return { user, workspaceId: user.workspaceId };
}

const chatRef = (workspaceId: string, chatId: string) => doc(db, "workspaces", workspaceId, "chats", chatId);

const toDate = (value: unknown) =>
  value && typeof (value as { toDate?: () => Date }).toDate === "function" ? (value as { toDate: () => Date }).toDate() : null;

export function getDirectChatId(firstUserId: string, secondUserId: string) {
  return [firstUserId, secondUserId].sort().join("__");
}

export const chatService = {
  async getWorkspaceMembers(): Promise<WorkspaceChatMember[]> {
    const { workspaceId } = session();
    const snapshot = await getDocs(collection(db, "workspaces", workspaceId, "members"));
    return snapshot.docs
      .filter((memberDoc) => memberDoc.data().disabled !== true)
      .map((memberDoc) => {
        const data = memberDoc.data();
        return {
          uid: memberDoc.id,
          displayName: String(data.displayName || data.email || "Workspace member"),
          email: String(data.email || ""),
          role: data.role as UserRole,
          department: data.department ? String(data.department) : undefined,
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  },

  async ensureDirectChat(otherMember: WorkspaceChatMember): Promise<string> {
    const { user, workspaceId } = session();
    const chatId = getDirectChatId(user.uid, otherMember.uid);
    await setDoc(
      chatRef(workspaceId, chatId),
      {
        workspaceId,
        participantIds: [user.uid, otherMember.uid].sort(),
        participants: { [user.uid]: user.displayName, [otherMember.uid]: otherMember.displayName },
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    return chatId;
  },

  /** The signed-in user's conversations, kept live. */
  subscribeChats(callback: (chats: ChatSummary[]) => void, onError?: (error: Error) => void): Unsubscribe {
    const { user, workspaceId } = session();
    const mine = query(collection(db, "workspaces", workspaceId, "chats"), where("participantIds", "array-contains", user.uid));
    return onSnapshot(
      mine,
      (snapshot) => callback(snapshot.docs.map((d) => {
        const data = d.data({ serverTimestamps: "estimate" });
        return {
          id: d.id,
          participantIds: data.participantIds ?? [],
          lastMessage: String(data.lastMessage || ""),
          lastSenderId: data.lastSenderId,
          lastMessageAt: toDate(data.lastMessageAt),
          unread: Number(data.unreadCounts?.[user.uid]) || 0,
          status: (data.status as ChatStatus) || "open",
          tags: Array.isArray(data.tags) ? data.tags : [],
          starred: Array.isArray(data.starredBy) && data.starredBy.includes(user.uid),
        };
      })),
      (error) => onError?.(error),
    );
  },

  subscribeMessages(chatId: string, callback: (messages: ChatMessageRecord[]) => void, onError?: (error: Error) => void): Unsubscribe {
    const { workspaceId } = session();
    const messagesRef = collection(db, "workspaces", workspaceId, "chats", chatId, "messages");
    return onSnapshot(
      query(messagesRef, where("workspaceId", "==", workspaceId)),
      (snapshot) => {
        const messages = snapshot.docs.map((messageDoc) => {
          const data = messageDoc.data({ serverTimestamps: "estimate" });
          return { ...data, id: messageDoc.id, createdAt: toDate(data.createdAt) } as ChatMessageRecord;
        });
        messages.sort((a, b) => (a.createdAt?.getTime() ?? Infinity) - (b.createdAt?.getTime() ?? Infinity));
        callback(messages);
      },
      (error) => onError?.(error),
    );
  },

  async sendMessage(chatId: string, recipientId: string, text: string, urgent = false) {
    const { user, workspaceId } = session();
    const trimmed = text.trim();
    if (!trimmed) return;

    const batch = writeBatch(db);
    batch.set(doc(collection(db, "workspaces", workspaceId, "chats", chatId, "messages")), {
      workspaceId,
      senderId: user.uid,
      senderName: user.displayName,
      text: trimmed,
      ...(urgent ? { priority: "urgent" } : {}),
      createdAt: serverTimestamp(),
    });
    batch.set(
      chatRef(workspaceId, chatId),
      {
        lastMessage: trimmed.slice(0, 200),
        lastSenderId: user.uid,
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        unreadCounts: { [recipientId]: increment(1) },
      },
      { merge: true },
    );
    await batch.commit();
  },

  async markRead(chatId: string) {
    const { user, workspaceId } = session();
    await setDoc(chatRef(workspaceId, chatId), { unreadCounts: { [user.uid]: 0 } }, { merge: true });
  },

  async setStatus(chatId: string, status: ChatStatus) {
    const { workspaceId } = session();
    await setDoc(chatRef(workspaceId, chatId), { status }, { merge: true });
  },

  async setTag(chatId: string, tag: string, on: boolean) {
    const { workspaceId } = session();
    await setDoc(chatRef(workspaceId, chatId), { tags: on ? arrayUnion(tag) : arrayRemove(tag) }, { merge: true });
  },

  async setStarred(chatId: string, on: boolean) {
    const { user, workspaceId } = session();
    await setDoc(chatRef(workspaceId, chatId), { starredBy: on ? arrayUnion(user.uid) : arrayRemove(user.uid) }, { merge: true });
  },
};

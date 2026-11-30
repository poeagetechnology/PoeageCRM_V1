import {
  addDoc,
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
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
  createdAt: unknown;
}

function getWorkspaceId() {
  const workspaceId = useAuthStore.getState().user?.workspaceId;
  if (!workspaceId) throw new Error("Your account is not connected to a workspace.");
  return workspaceId;
}

export function getDirectChatId(firstUserId: string, secondUserId: string) {
  return [firstUserId, secondUserId].sort().join("__");
}

export const chatService = {
  async getWorkspaceMembers(): Promise<WorkspaceChatMember[]> {
    const workspaceId = getWorkspaceId();
    const snapshot = await getDocs(collection(db, "workspaces", workspaceId, "members"));
    return snapshot.docs.map((memberDoc) => {
      const data = memberDoc.data();
      return {
        uid: memberDoc.id,
        displayName: String(data.displayName || data.email || "Workspace member"),
        email: String(data.email || ""),
        role: data.role as UserRole,
        department: data.department ? String(data.department) : undefined,
      };
    });
  },

  async ensureDirectChat(otherMember: WorkspaceChatMember): Promise<string> {
    const workspaceId = getWorkspaceId();
    const currentUser = useAuthStore.getState().user;
    if (!currentUser) throw new Error("Sign in before starting a conversation.");

    const chatId = getDirectChatId(currentUser.uid, otherMember.uid);
    await setDoc(
      doc(db, "workspaces", workspaceId, "chats", chatId),
      {
        workspaceId,
        participantIds: [currentUser.uid, otherMember.uid],
        participants: {
          [currentUser.uid]: currentUser.displayName,
          [otherMember.uid]: otherMember.displayName,
        },
        lastMessage: "",
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    return chatId;
  },

  subscribeMessages(chatId: string, callback: (messages: ChatMessageRecord[]) => void): Unsubscribe {
    const workspaceId = getWorkspaceId();
    const messagesRef = collection(db, "workspaces", workspaceId, "chats", chatId, "messages");
    const messagesQuery = query(messagesRef, where("workspaceId", "==", workspaceId));

    return onSnapshot(messagesQuery, (snapshot) => {
      const messages = snapshot.docs.map((messageDoc) => ({
        id: messageDoc.id,
        ...(messageDoc.data() as Omit<ChatMessageRecord, "id">),
      }));
      messages.sort((a, b) => {
        const aTime = a.createdAt && typeof (a.createdAt as { toMillis?: () => number }).toMillis === "function"
          ? (a.createdAt as { toMillis: () => number }).toMillis()
          : 0;
        const bTime = b.createdAt && typeof (b.createdAt as { toMillis?: () => number }).toMillis === "function"
          ? (b.createdAt as { toMillis: () => number }).toMillis()
          : 0;
        return aTime - bTime;
      });
      callback(messages);
    });
  },

  async sendMessage(chatId: string, text: string) {
    const workspaceId = getWorkspaceId();
    const currentUser = useAuthStore.getState().user;
    if (!currentUser) throw new Error("Sign in before sending a message.");

    const trimmed = text.trim();
    if (!trimmed) return;

    await addDoc(
      collection(db, "workspaces", workspaceId, "chats", chatId, "messages"),
      {
        workspaceId,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        text: trimmed,
        createdAt: serverTimestamp(),
      },
    );

    await setDoc(
      doc(db, "workspaces", workspaceId, "chats", chatId),
      {
        lastMessage: trimmed,
        lastSenderId: currentUser.uid,
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  },
};

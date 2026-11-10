import {
  collection,
  addDoc,
  updateDoc,
  getDocs,
  query,
  where,
  orderBy,
  doc,
  getDoc,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuthStore } from "@/hooks/useAuthStore";
import type { AttendanceRecord } from "@/types";

function getWorkspaceId() {
  const workspaceId = useAuthStore.getState().user?.workspaceId;
  if (!workspaceId) throw new Error("Your account is not connected to a workspace.");
  return workspaceId;
}

export const attendanceService = {
  async punchIn(userId: string, userName: string, userEmail: string) {
    const workspaceId = getWorkspaceId();
    const today = new Date().toISOString().split("T")[0];

    // Check if already punched in today
    const existing = await getDocs(
      query(
        collection(db, "attendance"),
        where("workspaceId", "==", workspaceId),
        where("userId", "==", userId),
        where("date", "==", today),
        where("status", "==", "punched_in"),
      ),
    );

    if (existing.docs.length > 0) {
      throw new Error("Already punched in today");
    }

    const record: Omit<AttendanceRecord, "id"> = {
      workspaceId,
      userId,
      userName,
      userEmail,
      punchInTime: new Date().toISOString(),
      date: today,
      status: "punched_in",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const docRef = await addDoc(collection(db, "attendance"), {
      ...record,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return { ...record, id: docRef.id } as AttendanceRecord;
  },

  async punchOut(userId: string, recordId: string) {
    const workspaceId = getWorkspaceId();
    const docRef = doc(db, "attendance", recordId);
    const now = new Date();
    const punchOutTime = now.toISOString();

    const docSnap = await getDoc(docRef);
    if (!docSnap.exists()) throw new Error("Attendance record not found.");
    const record = docSnap.data();
    if (record.workspaceId !== workspaceId || record.userId !== userId) {
      throw new Error("You cannot update this attendance record.");
    }
    if (record.status !== "punched_in") throw new Error("This attendance record is already closed.");
    const workingHours = (now.getTime() - new Date(record.punchInTime).getTime()) / (1000 * 60 * 60);

    await updateDoc(docRef, {
      punchOutTime,
      workingHours: Number(workingHours.toFixed(2)),
      status: "punched_out",
      updatedAt: serverTimestamp(),
    });

    return {
      punchOutTime,
      workingHours: Number(workingHours.toFixed(2)),
      status: "punched_out",
    };
  },

  async getTodayRecord(userId: string) {
    const today = new Date().toISOString().split("T")[0];

    const docs = await getDocs(
      query(
        collection(db, "attendance"),
        where("workspaceId", "==", getWorkspaceId()),
        where("userId", "==", userId),
        where("date", "==", today),
      ),
    );

    if (docs.docs.length === 0) return null;
    return {
      ...(docs.docs[0].data() as Record<string, any>),
      id: docs.docs[0].id,
    } as AttendanceRecord;
  },

  async getUserAttendance(userId: string, limit: number = 50) {
    const docs = await getDocs(
      query(
        collection(db, "attendance"),
        where("workspaceId", "==", getWorkspaceId()),
        where("userId", "==", userId),
        orderBy("date", "desc"),
      ),
    );

    return docs.docs.slice(0, limit).map((doc) => ({
      ...(doc.data() as Record<string, any>),
      id: doc.id,
    })) as AttendanceRecord[];
  },

  async getAllAttendance(limit: number = 200) {
    const docs = await getDocs(
      query(
        collection(db, "attendance"),
        where("workspaceId", "==", getWorkspaceId()),
        orderBy("createdAt", "desc"),
      ),
    );

    return docs.docs.slice(0, limit).map((doc) => ({
      ...(doc.data() as Record<string, any>),
      id: doc.id,
    })) as AttendanceRecord[];
  },

  async getAttendanceByDateRange(
    startDate: string,
    endDate: string,
    userId?: string,
  ) {
    const workspaceId = getWorkspaceId();
    let q;

    if (userId) {
      q = query(
        collection(db, "attendance"),
        where("workspaceId", "==", workspaceId),
        where("userId", "==", userId),
        where("date", ">=", startDate),
        where("date", "<=", endDate),
        orderBy("date", "desc"),
      );
    } else {
      q = query(
        collection(db, "attendance"),
        where("workspaceId", "==", workspaceId),
        where("date", ">=", startDate),
        where("date", "<=", endDate),
        orderBy("date", "desc"),
      );
    }

    const docs = await getDocs(q);
    return docs.docs.map((doc) => ({
      ...(doc.data() as Record<string, any>),
      id: doc.id,
    })) as AttendanceRecord[];
  },

  async deleteRecord(recordId: string) {
    const docRef = doc(db, "attendance", recordId);
    const snapshot = await getDoc(docRef);
    if (!snapshot.exists() || snapshot.data().workspaceId !== getWorkspaceId()) {
      throw new Error("Attendance record not found in this workspace.");
    }
    await updateDoc(docRef, {
      status: "absent",
      updatedAt: serverTimestamp(),
    });
  },
};

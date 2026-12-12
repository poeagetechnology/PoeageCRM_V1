import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit as limitTo,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type QueryConstraint,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuthStore } from "@/hooks/useAuthStore";
import { localDate } from "@/lib/dates";
import type { AttendanceRecord } from "@/types";

/** A shift left open longer than this was forgotten, not still running. */
export const MAX_SHIFT_HOURS = 24;

function getWorkspaceId() {
  const workspaceId = useAuthStore.getState().user?.workspaceId;
  if (!workspaceId) throw new Error("Your account is not connected to a workspace.");
  return workspaceId;
}

async function find(...constraints: QueryConstraint[]) {
  const snapshot = await getDocs(
    query(collection(db, "attendance"), where("workspaceId", "==", getWorkspaceId()), ...constraints),
  );
  return snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as AttendanceRecord);
}

/** One record per person per day, so a second punch-in cannot create a duplicate. */
const recordRef = (userId: string, date: string) =>
  doc(db, "attendance", `${getWorkspaceId()}_${userId.replace(/\//g, "_")}_${date}`);

export interface Person {
  userId: string;
  userName: string;
  userEmail: string;
  employeeId?: string;
}

function hoursBetween(from: string, to: Date) {
  return Number(Math.max(0, (to.getTime() - new Date(from).getTime()) / 3_600_000).toFixed(2));
}

export const attendanceService = {
  /** The running shift if there is one (it may have started yesterday), otherwise today's record. */
  async getCurrentRecord(userId: string) {
    const today = localDate();
    const [open, todays] = await Promise.all([
      find(where("userId", "==", userId), where("status", "==", "punched_in")),
      find(where("userId", "==", userId), where("date", "==", today)),
    ]);
    const running = open.find((r) => Date.now() - new Date(r.punchInTime).getTime() < MAX_SHIFT_HOURS * 3_600_000);
    const forgotten = open.filter((r) => r !== running && r.date !== today);
    return { record: running ?? todays[0] ?? null, forgotten };
  },

  async punchIn({ userId, userName, userEmail, employeeId }: Person) {
    const today = localDate();
    const existing = await find(where("userId", "==", userId), where("date", "==", today));
    if (existing.some((r) => r.status === "punched_in")) throw new Error("Already punched in today.");
    if (existing.some((r) => r.status === "punched_out")) throw new Error("Today's shift is already complete.");

    const now = new Date().toISOString();
    const data = {
      workspaceId: getWorkspaceId(),
      userId,
      userName,
      userEmail,
      ...(employeeId ? { employeeId } : {}),
      punchInTime: now,
      date: today,
      status: "punched_in" as const,
    };
    // A day already marked absent is corrected in place.
    const ref = existing[0] ? doc(db, "attendance", existing[0].id) : recordRef(userId, today);
    await setDoc(ref, { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    return { ...data, id: ref.id, createdAt: now, updatedAt: now } as AttendanceRecord;
  },

  async punchOut(userId: string, recordId: string) {
    const workspaceId = getWorkspaceId();
    const ref = doc(db, "attendance", recordId);
    const snapshot = await getDoc(ref);
    if (!snapshot.exists()) throw new Error("Attendance record not found.");
    const record = snapshot.data();
    if (record.workspaceId !== workspaceId || record.userId !== userId) {
      throw new Error("You cannot update this attendance record.");
    }
    if (record.status !== "punched_in") throw new Error("This attendance record is already closed.");

    const now = new Date();
    await updateDoc(ref, {
      punchOutTime: now.toISOString(),
      workingHours: hoursBetween(record.punchInTime, now),
      status: "punched_out",
      updatedAt: serverTimestamp(),
    });
  },

  /** HR only: record that someone did not work on a date. */
  async markAbsent(person: Person, date: string) {
    const existing = await find(where("userId", "==", person.userId), where("date", "==", date));
    const data = {
      workspaceId: getWorkspaceId(),
      userId: person.userId,
      userName: person.userName,
      userEmail: person.userEmail,
      ...(person.employeeId ? { employeeId: person.employeeId } : {}),
      punchInTime: "",
      date,
      status: "absent" as const,
    };
    const ref = existing[0] ? doc(db, "attendance", existing[0].id) : recordRef(person.userId, date);
    await setDoc(ref, { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  },

  async getUserAttendance(userId: string, limit: number = 50) {
    return find(where("userId", "==", userId), orderBy("date", "desc"), limitTo(limit));
  },

  async getAllAttendance(limit: number = 500) {
    return find(orderBy("date", "desc"), limitTo(limit));
  },

  async getAttendanceByDateRange(startDate: string, endDate: string) {
    return find(where("date", ">=", startDate), where("date", "<=", endDate), orderBy("date", "desc"));
  },
};

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuthStore } from "@/hooks/useAuthStore";
import type { Client, ClientSubscription, Invoice, PlanChangeRequest, Workspace, WorkspaceInvite } from "@/types";

function getWorkspaceId() {
  const workspaceId = useAuthStore.getState().user?.workspaceId;
  if (!workspaceId) throw new Error("Your account is not connected to a workspace.");
  return workspaceId;
}

export const subscriptionService = {
  async getWorkspace(): Promise<Workspace> {
    const workspaceId = getWorkspaceId();
    const snapshot = await getDoc(doc(db, "workspaces", workspaceId));
    if (!snapshot.exists()) throw new Error("Workspace not found. Please sign out and sign in again.");
    return { id: snapshot.id, ...snapshot.data() } as Workspace;
  },

  async getPlanChangeRequests(): Promise<PlanChangeRequest[]> {
    const requests = await getDocs(
      query(collection(db, "workspaces", getWorkspaceId(), "planChangeRequests"), orderBy("createdAt", "desc")),
    );
    return requests.docs.map((snapshot) => ({
      id: snapshot.id,
      ...snapshot.data(),
    } as PlanChangeRequest));
  },

  async getInvites(): Promise<WorkspaceInvite[]> {
    const invites = await getDocs(
      query(collection(db, "workspaces", getWorkspaceId(), "invites"), orderBy("createdAt", "desc")),
    );
    return invites.docs.map((snapshot) => {
      const data = snapshot.data();
      return {
        id: snapshot.id,
        ...data,
        expiresAt: data.expiresAt instanceof Timestamp
          ? data.expiresAt.toDate().toISOString()
          : String(data.expiresAt),
      } as WorkspaceInvite;
    });
  },

  async createInvite(email: string, role: WorkspaceInvite["role"]): Promise<string> {
    const workspaceId = getWorkspaceId();
    const userId = useAuthStore.getState().user?.uid;
    if (!userId) throw new Error("You need to sign in before inviting a teammate.");
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      throw new Error("Enter a valid email address.");
    }

    const invite = await addDoc(collection(db, "workspaces", workspaceId, "invites"), {
      email: normalizedEmail,
      role,
      status: "pending",
      createdBy: userId,
      createdAt: new Date().toISOString(),
      expiresAt: Timestamp.fromDate(new Date(Date.now() + 7 * 86400000)),
    });
    return invite.id;
  },

  async revokeInvite(inviteId: string): Promise<void> {
    const workspaceId = getWorkspaceId();
    await deleteDoc(doc(db, "workspaces", workspaceId, "invites", inviteId));
  },

  async requestPlanChange(requestedPlan: PlanChangeRequest["requestedPlan"], billingCycle: PlanChangeRequest["billingCycle"]) {
    const workspaceId = getWorkspaceId();
    const userId = useAuthStore.getState().user?.uid;
    if (!userId) throw new Error("You need to sign in before requesting a plan change.");
    const pending = await getDocs(
      query(collection(db, "workspaces", workspaceId, "planChangeRequests"), orderBy("createdAt", "desc")),
    );
    if (pending.docs.some((snapshot) => snapshot.data().status === "pending")) {
      throw new Error("There is already a plan change request awaiting review.");
    }

    await addDoc(collection(db, "workspaces", workspaceId, "planChangeRequests"), {
      requestedPlan,
      billingCycle,
      requestedBy: userId,
      status: "pending",
      createdAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  },

  async generateInvoice(subscription: ClientSubscription, client: Client): Promise<string> {
    const workspaceId = getWorkspaceId();
    if (subscription.status !== "active") throw new Error("Only active subscriptions can generate invoices.");
    if (subscription.clientId !== client.id) throw new Error("The selected client does not match this subscription.");

    const subscriptionRef = doc(db, "clientSubscriptions", subscription.id);
    const invoiceRef = doc(collection(db, "invoices"));
    const nextBillingDate = new Date(`${subscription.nextBillingDate}T00:00:00`);
    if (Number.isNaN(nextBillingDate.getTime())) throw new Error("The next billing date is invalid.");

    const dateToString = (date: Date) => date.toISOString().slice(0, 10);
    const invoiceNumber = `INV-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`;
    const invoice: Omit<Invoice, "id" | "createdAt" | "updatedAt"> = {
      invoiceNumber,
      clientId: client.id,
      client: client.company || client.name,
      clientEmail: client.email,
      clientAddress: client.address || "",
      status: "draft",
      issueDate: dateToString(new Date()),
      dueDate: dateToString(new Date(nextBillingDate.getTime() + 14 * 86400000)),
      lineItems: [{
        id: invoiceRef.id,
        description: `${subscription.name} — ${subscription.interval} service`,
        quantity: 1,
        rate: subscription.amount,
      }],
      taxPct: 0,
      discountPct: 0,
      notes: subscription.notes || "",
    };

    await runTransaction(db, async (transaction) => {
      const current = await transaction.get(subscriptionRef);
      if (!current.exists() || current.data().workspaceId !== workspaceId) {
        throw new Error("Subscription not found in this workspace.");
      }
      if (current.data().status !== "active") throw new Error("Only active subscriptions can generate invoices.");
      if (current.data().nextBillingDate !== subscription.nextBillingDate) {
        throw new Error("This subscription was updated. Refresh and try again.");
      }

      const next = new Date(`${subscription.nextBillingDate}T00:00:00`);
      const day = next.getDate();
      next.setDate(1);
      if (subscription.interval === "monthly") next.setMonth(next.getMonth() + 1);
      else next.setFullYear(next.getFullYear() + 1);
      const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
      next.setDate(Math.min(day, lastDay));

      transaction.set(invoiceRef, {
        ...invoice,
        workspaceId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      transaction.update(subscriptionRef, {
        nextBillingDate: dateToString(next),
        updatedAt: serverTimestamp(),
      });
    });

    return invoiceRef.id;
  },
};

import { doc, getDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import type { User } from "@/types";

export const workspaceService = {
  async setupWorkspace(workspaceName: string): Promise<User> {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser?.uid || !firebaseUser.email) {
      throw new Error("Sign in before setting up a workspace.");
    }

    const name = workspaceName.trim();
    if (!name) throw new Error("Workspace name is required.");
    if (name.length > 100) throw new Error("Workspace name must be 100 characters or fewer.");

    const { uid, email, displayName, photoURL } = firebaseUser;
    const profileRef = doc(db, "users", uid);
    const workspaceRef = doc(db, "workspaces", uid);
    const memberRef = doc(db, "workspaces", uid, "members", uid);
    const [profileSnapshot, workspaceSnapshot, memberSnapshot] = await Promise.all([
      getDoc(profileRef),
      getDoc(workspaceRef),
      getDoc(memberRef),
    ]);

    const profile = profileSnapshot.data();
    if (profileSnapshot.exists() && profile?.uid !== uid) {
      throw new Error("The account profile is incomplete or does not match the signed-in user.");
    }
    if (profile?.workspaceId && profile.workspaceId !== uid) {
      throw new Error("This account is already assigned to another workspace. Contact its administrator.");
    }
    if (workspaceSnapshot.exists() && workspaceSnapshot.data().ownerId !== uid) {
      throw new Error("This workspace belongs to another account.");
    }
    if (memberSnapshot.exists() && memberSnapshot.data().role !== "admin") {
      throw new Error("This account already has a non-admin workspace role. Contact its administrator.");
    }

    const user: User = {
      uid,
      email,
      displayName: profile?.displayName || displayName || email.split("@")[0],
      workspaceId: uid,
      role: "admin",
      department: profile?.department,
      photoURL: profile?.photoURL || photoURL || undefined,
      createdAt: typeof profile?.createdAt === "string" ? profile.createdAt : new Date().toISOString(),
    };

    const batch = writeBatch(db);
    if (!workspaceSnapshot.exists()) {
      batch.set(workspaceRef, {
        name,
        ownerId: uid,
        planId: "starter",
        subscriptionStatus: "active",
        billingCycle: "monthly",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (!memberSnapshot.exists()) {
      batch.set(memberRef, {
        userId: uid,
        role: "admin",
        displayName: user.displayName,
        email: user.email,
        department: user.department,
        joinedAt: serverTimestamp(),
      });
    }
    if (profileSnapshot.exists()) {
      batch.update(profileRef, {
        workspaceId: uid,
        role: "admin",
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(profileRef, {
        ...user,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return user;
  },
};

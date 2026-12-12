import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendEmailVerification,
  updateProfile,
  onAuthStateChanged,
  sendPasswordResetEmail,
  type User as FirebaseUser,
  type UserCredential,
} from "firebase/auth";
import { doc, getDoc, runTransaction, serverTimestamp, Timestamp } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import type { User, UserRole } from "@/types";
import { workspaceService } from "@/services/workspaceService";

interface SignUpInvite {
  workspaceId: string;
  inviteId: string;
}

const INVITABLE_ROLES: UserRole[] = ["project_manager", "team_lead", "sales_user", "developer", "hr", "finance"];
const PENDING_INVITE_KEY = "poeagecrm-pending-invite";
// In memory only, so a tab closed during sign-up cannot leave the app waiting forever.
let accountSetupInProgress = false;

export const authService = {
  async sendPasswordReset(email: string) {
    const normalizedEmail = email.trim().toLowerCase();
    await sendPasswordResetEmail(auth, normalizedEmail);
  },
  rememberInvitation(invitation: SignUpInvite) {
    localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify(invitation));
  },

  async signIn(email: string, password: string) {
    const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    try {
      return await this.getProfile(cred.user.uid);
    } catch (e) {
      if (!cred.user.emailVerified && localStorage.getItem(PENDING_INVITE_KEY)) {
        try {
          await sendEmailVerification(cred.user, {
            url: `${window.location.origin}/signin`,
            handleCodeInApp: false,
          });
        } finally {
          await signOut(auth);
        }
        throw new Error("Verify your invited email address using the link we just sent, then sign in again.");
      }
      throw e;
    }
  },

  async signUp(
    email: string,
    password: string,
    displayName: string,
    workspaceName: string,
    invitation?: SignUpInvite,
  ) {
    if (invitation) {
      const inviteSnap = await getDoc(doc(db, "workspaces", invitation.workspaceId, "invites", invitation.inviteId));
      const invite = inviteSnap.data();
      if (!inviteSnap.exists() || !invite) throw new Error("This invitation is no longer available.");
      if (String(invite.email).toLowerCase() !== email.trim().toLowerCase()) {
        throw new Error("This invitation was sent to a different email address.");
      }
      const expiry = invite.expiresAt instanceof Timestamp
        ? invite.expiresAt.toMillis()
        : new Date(String(invite.expiresAt)).getTime();
      if (invite.status !== "pending" || expiry <= Date.now()) {
        throw new Error("This invitation has expired or has already been used.");
      }
      if (!INVITABLE_ROLES.includes(invite.role as UserRole)) {
        throw new Error("This invitation has an invalid access role.");
      }
      localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify(invitation));
    }

    const normalizedEmail = email.trim().toLowerCase();
    accountSetupInProgress = true;
    let cred: UserCredential;
    try {
      cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
    } catch (e) {
      accountSetupInProgress = false;
      if (invitation) localStorage.removeItem(PENDING_INVITE_KEY);
      throw e;
    }
    try {
      await updateProfile(cred.user, { displayName });
      if (invitation) {
        await sendEmailVerification(cred.user, {
          url: `${window.location.origin}/signin`,
          handleCodeInApp: false,
        });
        await signOut(auth);
        return null;
      }

      return await workspaceService.setupWorkspace(workspaceName);
    } catch (e) {
      if (auth.currentUser?.uid === cred.user.uid) await signOut(auth);
      throw e;
    } finally {
      accountSetupInProgress = false;
    }
  },

  async signOut() {
    await signOut(auth);
  },

  async getProfile(uid: string): Promise<User | null> {
    const snap = await getDoc(doc(db, "users", uid));
    const profile = snap.exists() ? (snap.data() as Partial<User>) : null;
    const firebaseUser = auth.currentUser;
    const pendingInvite = localStorage.getItem(PENDING_INVITE_KEY);
    if (pendingInvite) {
      try {
        if (!firebaseUser?.emailVerified) throw new Error("Verify your invited email address before joining the workspace.");
        const invitation = JSON.parse(pendingInvite) as SignUpInvite;
        if (!invitation.workspaceId || !invitation.inviteId) {
          localStorage.removeItem(PENDING_INVITE_KEY);
          throw new Error("The saved workspace invitation is invalid.");
        }
        return await this.acceptInvitation(uid, invitation);
      } catch (e) {
        // An account that already has a workspace must not be locked out by an invitation it cannot use.
        if (!profile?.workspaceId) throw e;
        if (firebaseUser?.emailVerified) localStorage.removeItem(PENDING_INVITE_KEY);
      }
    }
    if (profile?.workspaceId) {
      if (profile.workspaceId === uid) {
        const memberSnap = await getDoc(doc(db, "workspaces", uid, "members", uid));
        if (!memberSnap.exists()) return null;
      }
      return profile as User;
    }
    return null;
  },

  isAccountSetupInProgress() {
    return accountSetupInProgress;
  },

  async acceptInvitation(uid: string, invitation: SignUpInvite): Promise<User> {
    const firebaseUser = auth.currentUser;
    const firebaseEmail = firebaseUser?.email;
    if (!firebaseUser || !firebaseEmail || !firebaseUser.emailVerified) {
      throw new Error("Verify your email address before joining the workspace.");
    }

    const profileRef = doc(db, "users", uid);
    const inviteRef = doc(db, "workspaces", invitation.workspaceId, "invites", invitation.inviteId);
    const memberRef = doc(db, "workspaces", invitation.workspaceId, "members", uid);
    const user = await runTransaction(db, async (transaction) => {
      const [profileSnap, inviteSnap, memberSnap] = await Promise.all([
        transaction.get(profileRef),
        transaction.get(inviteRef),
        transaction.get(memberRef),
      ]);
      const existing = profileSnap.data() as User | undefined;
      if (existing?.workspaceId === invitation.workspaceId) return existing;
      const invite = inviteSnap.data();
      const expiry = invite?.expiresAt instanceof Timestamp
        ? invite.expiresAt.toMillis()
        : new Date(String(invite?.expiresAt)).getTime();
      if (!inviteSnap.exists() || !invite || invite.status !== "pending" || expiry <= Date.now()) {
        throw new Error("This invitation has expired or has already been used.");
      }
      if (String(invite.email).toLowerCase() !== firebaseEmail.toLowerCase()) {
        throw new Error("This invitation was sent to a different email address.");
      }
      if (!INVITABLE_ROLES.includes(invite.role as UserRole)) {
        throw new Error("This invitation has an invalid access role.");
      }

      const newUser: User = {
        uid,
        email: firebaseEmail,
        displayName: existing?.displayName || firebaseUser.displayName || "User",
        workspaceId: invitation.workspaceId,
        invitationId: invitation.inviteId,
        role: invite.role as UserRole,
        department: existing?.department,
        photoURL: existing?.photoURL,
        createdAt: existing?.createdAt || new Date().toISOString(),
      };
      if (!memberSnap.exists()) {
        transaction.set(memberRef, {
          userId: uid,
          role: newUser.role,
          displayName: newUser.displayName,
          email: newUser.email,
          department: newUser.department,
          inviteId: invitation.inviteId,
          joinedAt: serverTimestamp(),
        });
      } else if (memberSnap.data().role !== newUser.role) {
        throw new Error("You already have a different role in this workspace.");
      }
      transaction.update(inviteRef, {
        status: "accepted",
        acceptedBy: uid,
        acceptedAt: new Date().toISOString(),
      });
      if (profileSnap.exists()) {
        transaction.update(profileRef, {
          workspaceId: newUser.workspaceId,
          invitationId: newUser.invitationId,
          role: newUser.role,
          updatedAt: serverTimestamp(),
        });
      } else {
        transaction.set(profileRef, {
          ...newUser,
          createdAt: serverTimestamp(),
        });
      }
      return newUser;
    });

    localStorage.removeItem(PENDING_INVITE_KEY);
    return user;
  },

  onAuthStateChange(cb: (user: FirebaseUser | null) => void) {
    return onAuthStateChanged(auth, cb);
  },
};

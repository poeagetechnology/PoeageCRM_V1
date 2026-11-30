import { useState } from "react";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { Mail, Lock, User, Building2, Zap, Eye, EyeOff } from "lucide-react";
import { authService } from "@/services/authService";
import { useAuthStore } from "@/hooks/useAuthStore";
import { Button, Input } from "@/components/ui";

interface FormData {
  displayName: string;
  workspaceName: string;
  email: string;
  password: string;
  confirm: string;
}

export function SignUpPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const inviteWorkspaceId = searchParams.get("workspaceId");
  const inviteId = searchParams.get("inviteId");
  const invitation = inviteWorkspaceId && inviteId
    ? { workspaceId: inviteWorkspaceId, inviteId }
    : undefined;
  const { setUser } = useAuthStore();
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [verificationSent, setVerificationSent] = useState(false);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormData>();

  const onSubmit = async (data: FormData) => {
    setError("");
    if (Boolean(inviteWorkspaceId) !== Boolean(inviteId)) {
      setError("This invitation link is invalid. Ask the workspace owner to send a new one.");
      return;
    }
    try {
      const user = await authService.signUp(
        data.email,
        data.password,
        data.displayName,
        data.workspaceName || "",
        invitation,
      );
      if (!user) {
        setVerificationSent(true);
        return;
      }
      setUser(user);
      navigate("/dashboard");
    } catch (e: any) {
      if (invitation && e.code === "auth/email-already-in-use") {
        const params = new URLSearchParams({
          workspaceId: invitation.workspaceId,
          inviteId: invitation.inviteId,
          email: data.email,
        });
        navigate(`/signin?${params.toString()}`);
        return;
      }
      setError(
        e.code === "auth/email-already-in-use"
          ? "Email already in use."
          : e.code === "auth/weak-password"
            ? "Password is too weak. Use at least 6 characters."
            : e.code === "auth/invalid-email"
              ? "Enter a valid email address."
          : e instanceof Error ? e.message : "Sign up failed. Please try again.",
      );
    }
  };

  return (
    <div
      className="min-h-screen bg-surface-950 flex items-center justify-center p-4"
      style={{
        backgroundImage:
          "radial-gradient(at 30% 20%, rgba(59,130,246,0.07) 0px, transparent 60%), radial-gradient(at 80% 80%, rgba(139,92,246,0.05) 0px, transparent 60%)",
      }}
    >
      <div className="w-full max-w-md animate-in">
        <div className="flex items-center gap-3 justify-center mb-8">
          <div className="w-10 h-10 rounded-xl bg-brand-500 flex items-center justify-center shadow-glow-blue">
            <Zap size={20} className="text-white" fill="white" />
          </div>
          <span className="font-display font-bold text-2xl text-white">
            PoeageCRM
          </span>
        </div>

        <div className="card p-8">
          <div className="mb-6">
            <h1 className="font-display font-bold text-2xl text-white mb-1">
              Create account
            </h1>
            <p className="text-white/40 text-sm">
              Get started with your workspace
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-danger/10 border border-danger/20 rounded-lg text-sm text-danger">
              {error}
            </div>
          )}
          {verificationSent && (
            <div className="mb-4 p-3 bg-success/10 border border-success/20 rounded-lg text-sm text-success">
              Verify your email using the link we sent, then sign in to join the workspace.
            </div>
          )}

          <form
            onSubmit={handleSubmit(onSubmit)}
            className="flex flex-col gap-4"
          >
            <Input
              label="Full Name"
              placeholder="Jane Smith"
              icon={<User size={14} />}
              error={errors.displayName?.message}
              {...register("displayName", { required: "Name is required" })}
            />
            {invitation ? (
              <div className="rounded-lg border border-brand-500/20 bg-brand-500/5 p-3 text-sm text-brand-300">
                You were invited to join a company workspace. Create your account with the invited email address.
              </div>
            ) : (
              <Input
                label="Company / Workspace"
                placeholder="Acme Inc."
                icon={<Building2 size={14} />}
                error={errors.workspaceName?.message}
                {...register("workspaceName", { required: "Workspace name is required" })}
              />
            )}
            <Input
              label="Email"
              type="email"
              placeholder="you@company.com"
              icon={<Mail size={14} />}
              error={errors.email?.message}
              {...register("email", { required: "Email is required" })}
            />
            <div className="flex flex-col gap-1">
              <label className="label">Password</label>
              <div className="relative">
                <Lock
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30"
                />
                <input
                  type={showPw ? "text" : "password"}
                  placeholder="Min. 6 characters"
                  className="input pl-9 pr-9"
                  {...register("password", {
                    required: "Password is required",
                    minLength: { value: 6, message: "Min 6 characters" },
                  })}
                />
                <button
                  type="button"
                  onClick={() => setShowPw(!showPw)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60"
                >
                  {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              {errors.password && (
                <p className="text-xs text-danger">{errors.password.message}</p>
              )}
            </div>
            <Input
              label="Confirm Password"
              type="password"
              placeholder="Repeat password"
              icon={<Lock size={14} />}
              error={errors.confirm?.message}
              {...register("confirm", {
                required: "Please confirm password",
                validate: (v) =>
                  v === watch("password") || "Passwords do not match",
              })}
            />
            <Button
              type="submit"
              loading={isSubmitting}
              className="w-full justify-center mt-2"
              size="lg"
            >
              {invitation ? "Join Workspace" : "Create Account"}
            </Button>
          </form>

          <p className="text-center text-sm text-white/30 mt-6">
            Already have an account?{" "}
            <Link
              to="/signin"
              className="text-brand-400 hover:text-brand-300 font-medium transition-colors"
            >
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

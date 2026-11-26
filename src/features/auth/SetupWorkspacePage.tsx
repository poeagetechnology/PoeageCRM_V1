import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { Building2, Zap } from "lucide-react";
import { onAuthStateChanged, type User as FirebaseUser } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useAuthStore } from "@/hooks/useAuthStore";
import { workspaceService } from "@/services/workspaceService";
import { Button, Input, LoadingSpinner } from "@/components/ui";

interface FormData {
  workspaceName: string;
}

export function SetupWorkspacePage() {
  const navigate = useNavigate();
  const { setUser } = useAuthStore();
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [error, setError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>();

  useEffect(() => onAuthStateChanged(auth, (user) => {
    setFirebaseUser(user);
    setAuthReady(true);
  }), []);

  const onSubmit = async ({ workspaceName }: FormData) => {
    setError("");
    try {
      const user = await workspaceService.setupWorkspace(workspaceName);
      setUser(user);
      navigate("/dashboard", { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Workspace setup failed. Please try again.");
    }
  };

  if (!authReady) {
    return <div className="min-h-screen flex items-center justify-center"><LoadingSpinner /></div>;
  }
  if (!firebaseUser) return <Navigate to="/signin" replace />;

  return (
    <div className="min-h-screen bg-surface-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md animate-in">
        <div className="flex items-center gap-3 justify-center mb-8">
          <div className="w-10 h-10 rounded-xl bg-brand-500 flex items-center justify-center shadow-glow-blue">
            <Zap size={20} className="text-white" fill="white" />
          </div>
          <span className="font-display font-bold text-2xl text-white">PoeageCRM</span>
        </div>

        <div className="card p-8">
          <div className="mb-6">
            <h1 className="font-display font-bold text-2xl text-white mb-1">Set up your workspace</h1>
            <p className="text-white/40 text-sm">Choose a name to finish setting up your account.</p>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-danger/10 border border-danger/20 rounded-lg text-sm text-danger">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <Input
              label="Company / Workspace"
              placeholder="Acme Inc."
              icon={<Building2 size={14} />}
              error={errors.workspaceName?.message}
              {...register("workspaceName", {
                required: "Workspace name is required",
                maxLength: { value: 100, message: "Workspace name must be 100 characters or fewer" },
              })}
            />
            <Button type="submit" loading={isSubmitting} className="w-full justify-center mt-2" size="lg">
              Create Workspace
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}

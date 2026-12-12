import { useState, useEffect, useCallback } from "react";
import { Clock, LogIn, LogOut, AlertCircle } from "lucide-react";
import { useAuthStore } from "@/hooks/useAuthStore";
import { attendanceService } from "@/services/attendanceService";
import { Button } from "@/components/ui";
import { useToast } from "@/hooks/useToast";
import { parseDate, localDate } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import type { AttendanceRecord } from "@/types";

const clockTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });

const shortDate = (date: string) =>
  parseDate(date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export function PunchInOutPage() {
  const { user } = useAuthStore();
  const { error: showError, success: showSuccess } = useToast();
  const [record, setRecord] = useState<AttendanceRecord | null>(null);
  const [forgotten, setForgotten] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [time, setTime] = useState(new Date());

  const load = useCallback(async () => {
    if (!user?.uid) return;
    try {
      const current = await attendanceService.getCurrentRecord(user.uid);
      setRecord(current.record);
      setForgotten(current.forgotten);
      setLoadError("");
    } catch (e) {
      setLoadError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [user?.uid]);

  useEffect(() => { void load(); }, [load]);

  // The date is part of the dependency so the page reloads itself after midnight.
  const today = localDate(time);
  useEffect(() => { void load(); }, [today, load]);

  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const run = async (action: () => Promise<unknown>, done: string, failed: string) => {
    setSubmitting(true);
    try {
      await action();
      await load();
      showSuccess(done);
    } catch (e) {
      showError(failed, errorMessage(e));
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  const handlePunchIn = () => {
    if (!user) return;
    void run(
      () => attendanceService.punchIn({ userId: user.uid, userName: user.displayName, userEmail: user.email }),
      "Punched in successfully!",
      "Failed to punch in",
    );
  };

  const handlePunchOut = () => {
    if (!user || !record) return;
    void run(() => attendanceService.punchOut(user.uid, record.id), "Punched out successfully!", "Failed to punch out");
  };

  const isPunchedIn = record?.status === "punched_in";
  const isPunchedOut = record?.status === "punched_out";
  // Time worked so far while the shift is running.
  const hours = isPunchedIn
    ? Math.max(0, (time.getTime() - new Date(record.punchInTime).getTime()) / 3_600_000)
    : record?.workingHours ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display font-bold text-3xl text-theme mb-1">Time Tracking</h1>
        <p className="text-theme-muted">Manage your daily punch in/out records</p>
      </div>

      {loadError && (
        <div role="alert" className="card p-4 flex items-center justify-between gap-3 text-sm text-danger">
          <span>Could not load your attendance: {loadError}</span>
          <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
        </div>
      )}

      {forgotten.length > 0 && (
        <div className="flex items-start gap-3 p-3 bg-warning/10 border border-warning/20 rounded-lg text-sm text-warning">
          <AlertCircle size={18} className="shrink-0" />
          <span>
            No punch out was recorded for {forgotten.map((r) => shortDate(r.date)).join(", ")}. Ask HR to correct it.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card p-8 flex flex-col items-center justify-center">
          <div className="w-24 h-24 rounded-full bg-brand-500/10 border-2 border-brand-500/30 flex items-center justify-center mb-6">
            <Clock size={40} className="text-brand-400" />
          </div>
          <div className="text-5xl font-bold text-theme font-mono mb-2">
            {time.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true })}
          </div>
          <div className="text-theme-muted text-sm">Current time</div>
          <div className="text-xs text-theme-faint mt-4">
            {time.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}
          </div>
        </div>

        <div className="card p-8 flex flex-col justify-between">
          <div>
            <h2 className="font-display font-bold text-xl text-theme mb-6">Today's Status</h2>

            {loading && <p className="text-sm text-theme-soft">Loading…</p>}

            {!loading && !record && !loadError && (
              <div className="flex items-center gap-3 p-3 bg-warning/10 border border-warning/20 rounded-lg">
                <AlertCircle size={18} className="text-warning flex-shrink-0" />
                <span className="text-sm text-warning">No punch in recorded yet</span>
              </div>
            )}

            {record?.status === "absent" && (
              <p className="text-sm text-danger">Today is marked as absent. Punching in will correct it.</p>
            )}

            {record && record.status !== "absent" && (
              <div className="space-y-4">
                <div>
                  <div className="text-theme-faint text-sm mb-1">Punch In Time</div>
                  <div className="text-2xl font-bold text-theme">{clockTime(record.punchInTime)}</div>
                  {record.date !== today && <div className="text-xs text-theme-soft">Shift started {shortDate(record.date)}</div>}
                </div>

                {isPunchedOut && record.punchOutTime && (
                  <>
                    <div>
                      <div className="text-theme-faint text-sm mb-1">Punch Out Time</div>
                      <div className="text-2xl font-bold text-theme">{clockTime(record.punchOutTime)}</div>
                    </div>
                    <div className="bg-success/10 border border-success/20 rounded-lg p-4">
                      <div className="text-theme-faint text-sm mb-1">Total Hours Worked</div>
                      <div className="text-3xl font-bold text-success">{record.workingHours?.toFixed(2)} hrs</div>
                    </div>
                  </>
                )}

                {isPunchedIn && (
                  <div className="bg-brand-500/10 border border-brand-500/20 rounded-lg p-4">
                    <div className="text-theme-faint text-sm">Status</div>
                    <div className="text-lg font-semibold text-brand-400 mt-1">Currently Punched In</div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mt-6 flex gap-3">
            {!isPunchedIn ? (
              <Button
                onClick={handlePunchIn}
                disabled={loading || submitting || isPunchedOut || Boolean(loadError)}
                loading={submitting}
                size="lg"
                className="flex-1 justify-center gap-2"
              >
                {!submitting && <LogIn size={18} />}
                Punch In
              </Button>
            ) : (
              <Button
                onClick={handlePunchOut}
                disabled={submitting}
                loading={submitting}
                variant="danger"
                size="lg"
                className="flex-1 justify-center gap-2"
              >
                {!submitting && <LogOut size={18} />}
                Punch Out
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card p-4">
          <div className="text-theme-faint text-xs font-medium uppercase mb-2">Today's Hours</div>
          <div className="text-2xl font-bold text-theme">{hours.toFixed(2)}h</div>
        </div>

        <div className="card p-4">
          <div className="text-theme-faint text-xs font-medium uppercase mb-2">Status</div>
          <div className="flex items-center gap-2">
            <div className={`w-3 h-3 rounded-full ${isPunchedIn ? "bg-brand-400" : isPunchedOut ? "bg-success" : "bg-warning"}`} />
            <span className="text-sm font-medium text-theme capitalize">
              {record?.status.replace("_", " ") || "Not started"}
            </span>
          </div>
        </div>

        <div className="card p-4">
          <div className="text-theme-faint text-xs font-medium uppercase mb-2">Employee</div>
          <div className="text-sm font-medium text-theme truncate">{user?.displayName}</div>
        </div>
      </div>
    </div>
  );
}

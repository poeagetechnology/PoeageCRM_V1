import { useState, useEffect } from "react";
import { Calendar, Download, Search, Loader2 } from "lucide-react";
import { useAuthStore } from "@/hooks/useAuthStore";
import { attendanceService } from "@/services/attendanceService";
import { Button, Input } from "@/components/ui";
import { useToast } from "@/hooks/useToast";
import { access } from "@/lib/access";
import { downloadCsv } from "@/lib/csv";
import { localDate, parseDate } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import type { AttendanceRecord } from "@/types";

const clockTime = (iso?: string) =>
  iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true }) : "-";

const STATUS_COLORS: Record<string, string> = {
  punched_in: "text-brand-400 bg-brand-500/10",
  punched_out: "text-success bg-success/10",
  absent: "text-danger bg-danger/10",
};

export function AttendanceHistoryPage() {
  const { user } = useAuthStore();
  const { error: showError } = useToast();
  const canViewAll = access.viewAllAttendance(user?.role);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [viewMode, setViewMode] = useState<"personal" | "all">(canViewAll ? "all" : "personal");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!user?.uid) return;
      try {
        setLoading(true);
        // With a date range, ask for that range so older records are not cut off.
        let data: AttendanceRecord[];
        if (viewMode === "all" && canViewAll) {
          data = startDate || endDate
            ? await attendanceService.getAttendanceByDateRange(startDate || "0000-01-01", endDate || "9999-12-31")
            : await attendanceService.getAllAttendance(500);
        } else {
          data = await attendanceService.getUserAttendance(user.uid, 500);
        }
        if (!cancelled) setRecords(data);
      } catch (e) {
        if (!cancelled) {
          setRecords([]);
          showError("Failed to load attendance records", errorMessage(e));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, startDate, endDate, user?.uid, canViewAll]);

  const term = searchTerm.trim().toLowerCase();
  const filteredRecords = records.filter(
    (r) =>
      (!term || (r.userName || "").toLowerCase().includes(term) || (r.userEmail || "").toLowerCase().includes(term)) &&
      (!startDate || r.date >= startDate) &&
      (!endDate || r.date <= endDate),
  );

  const exportToCSV = () => {
    downloadCsv(`attendance-${localDate()}.csv`, [
      ["Date", "Employee Name", "Email", "Punch In Time", "Punch Out Time", "Hours Worked", "Status"],
      ...filteredRecords.map((r) => [
        r.date,
        r.userName,
        r.userEmail,
        clockTime(r.punchInTime),
        clockTime(r.punchOutTime),
        r.workingHours?.toFixed(2) ?? "-",
        r.status.replace("_", " "),
      ]),
    ]);
  };

  const stats = [
    { label: "Total Records", value: filteredRecords.length, color: "text-theme" },
    { label: "Punched In", value: filteredRecords.filter((r) => r.status === "punched_in").length, color: "text-brand-400" },
    { label: "Punched Out", value: filteredRecords.filter((r) => r.status === "punched_out").length, color: "text-success" },
    { label: "Total Hours", value: `${filteredRecords.reduce((sum, r) => sum + (r.workingHours || 0), 0).toFixed(2)}h`, color: "text-theme" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display font-bold text-3xl text-theme mb-1">Attendance History</h1>
        <p className="text-theme-muted">
          {viewMode === "personal" ? "View your attendance records" : "View all employee attendance records"}
        </p>
      </div>

      <div className="card p-6 space-y-4">
        <div className="flex flex-col sm:flex-row gap-4 items-end">
          <div className="flex-1 w-full">
            <Input
              placeholder="Search by name or email..."
              icon={<Search size={14} />}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="flex gap-2">
            <input type="date" aria-label="From date" value={startDate} max={endDate || undefined}
              onChange={(e) => setStartDate(e.target.value)} className="input" />
            <input type="date" aria-label="To date" value={endDate} min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)} className="input" />
          </div>

          <Button onClick={exportToCSV} variant="secondary" size="md" disabled={filteredRecords.length === 0}>
            <Download size={16} />
            Export CSV
          </Button>
        </div>

        {canViewAll && (
          <div className="flex gap-2 pt-2 border-t border-white/5">
            {([["personal", "My Records"], ["all", "All Records"]] as const).map(([mode, label]) => (
              <button
                key={mode}
                onClick={() => setViewMode(mode)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  viewMode === mode ? "bg-brand-500 text-white" : "bg-white/5 text-theme-muted hover:bg-white/10"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <div key={stat.label} className="card p-4">
            <div className="text-theme-faint text-xs font-medium uppercase mb-2">{stat.label}</div>
            <div className={`text-2xl font-bold ${stat.color}`}>{stat.value}</div>
          </div>
        ))}
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-8 flex items-center justify-center gap-2 text-theme-muted">
            <Loader2 size={18} className="animate-spin" />
            Loading records...
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="p-8 text-center text-theme-muted">
            <Calendar size={32} className="mx-auto mb-3 opacity-50" />
            <p>No attendance records found</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-white/5">
                  {["Date", "Employee", "Punch In", "Punch Out", "Hours", "Status"].map((h) => (
                    <th key={h} className="px-6 py-3 text-left text-xs font-semibold text-theme-faint uppercase">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredRecords.map((record) => (
                  <tr key={record.id} className="border-b border-white/5 hover:bg-white/5 transition-colors">
                    <td className="px-6 py-4 text-sm text-theme">
                      {parseDate(record.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-sm font-medium text-theme">{record.userName}</div>
                      <div className="text-xs text-theme-faint">{record.userEmail}</div>
                    </td>
                    <td className="px-6 py-4 text-sm text-theme">{clockTime(record.punchInTime)}</td>
                    <td className="px-6 py-4 text-sm text-theme">{clockTime(record.punchOutTime)}</td>
                    <td className="px-6 py-4 text-sm font-semibold text-theme">
                      {record.workingHours != null ? `${record.workingHours.toFixed(2)}h` : "-"}
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-block px-3 py-1 rounded-full text-xs font-medium capitalize ${STATUS_COLORS[record.status] ?? "text-theme-muted"}`}>
                        {record.status.replace("_", " ")}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

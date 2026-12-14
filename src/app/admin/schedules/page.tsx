"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { Booking, LeaveException, RecurringScheduleDay, Therapist } from "@/lib/types";
import {
  createPeriodId,
  ensureSchedulePeriodIds,
  findConflictingBookingsForSchedule,
  generateCandidateSlotsForDay,
  parseTimeToMinutes,
  suggestNextAvailablePeriod,
} from "@/lib/utils/schedule-slots";
import { useUndoRedo } from "@/lib/hooks/use-undo-redo";
import {
  Calendar,
  Clock,
  Plus,
  Trash2,
  Save,
  AlertCircle,
  CheckCircle2,
  ShieldAlert,
  RotateCcw,
  Copy,
  FileText,
} from "lucide-react";

const ORDERED_DAY_INDEXES = [1, 2, 3, 4, 5, 6, 0]; // Monday through Sunday

interface SavedDraftInfo {
  id: string;
  title: string;
  payload: RecurringScheduleDay[];
  savedByName: string;
  updatedAt: string;
}

function SuperAdminSchedulesContent() {
  const searchParams = useSearchParams();
  const initialTherapistParam = searchParams.get("therapistId") || "global";

  const [therapists, setTherapists] = useState<Therapist[]>([]);
  const [globalSchedule, setGlobalSchedule] = useState<RecurringScheduleDay[]>([]);
  const [therapistSchedules, setTherapistSchedules] = useState<Record<string, RecurringScheduleDay[]>>({});
  const [draftsByTherapist, setDraftsByTherapist] = useState<Record<string, SavedDraftInfo>>({});
  const [leaveExceptions, setLeaveExceptions] = useState<LeaveException[]>([]);
  const [upcomingBookings, setUpcomingBookings] = useState<Booking[]>([]);

  const [selectedTherapistId, setSelectedTherapistId] = useState<string>(initialTherapistParam);
  const {
    present: draftSchedule,
    baseline: savedBaseline,
    canUndo,
    canRedo,
    isDirty,
    set: setDraftSchedule,
    undo,
    redo,
    discard,
    reset: resetScheduleHistory,
  } = useUndoRedo<RecurringScheduleDay[]>([]);

  const [copySourceDay, setCopySourceDay] = useState<number | null>(null);
  const [copyTargets, setCopyTargets] = useState<number[]>([]);
  const [reviewSummaryOpen, setReviewSummaryOpen] = useState(false);

  const [leaveDate, setLeaveDate] = useState("");
  const [leaveReason, setLeaveReason] = useState("");
  const [leaveScope, setLeaveScope] = useState<"selected" | "all">("selected");

  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [addingLeave, setAddingLeave] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  // Warn before navigating away with unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  const loadData = async (scopeIdOverride?: string) => {
    const targetScope = scopeIdOverride || selectedTherapistId;
    setLoading(true);
    setErrorMsg(null);
    setForbidden(false);
    try {
      const res = await fetch("/api/admin/schedules");
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load therapist schedules");
      }

      setTherapists(data.therapists || []);
      setGlobalSchedule(data.globalSchedule || []);
      setTherapistSchedules(data.therapistSchedules || {});
      setDraftsByTherapist(data.draftsByTherapist || {});
      setLeaveExceptions(data.leaveExceptions || []);
      setUpcomingBookings(data.upcomingBookings || []);

      const activeSched =
        targetScope === "global"
          ? data.globalSchedule || []
          : data.therapistSchedules?.[targetScope] || data.globalSchedule || [];
      const cleanBaseline = ensureSchedulePeriodIds(structuredClone(activeSched));
      resetScheduleHistory(cleanBaseline);

      // Restore unsaved working draft if returning from booking conflict resolution
      try {
        const preservedRaw = sessionStorage.getItem(`apv_schedule_unsaved_${targetScope}`);
        if (preservedRaw) {
          const parsedDraft = JSON.parse(preservedRaw);
          if (Array.isArray(parsedDraft) && parsedDraft.length > 0) {
            setDraftSchedule(ensureSchedulePeriodIds(parsedDraft));
            showToast("Restored your unsaved schedule draft and refreshed booking conflicts.");
          }
        }
      } catch {}
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load schedules");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(initialTherapistParam);
  }, []);

  const preserveUnsavedDraftForNavigation = () => {
    if (!isDirty) return;
    try {
      sessionStorage.setItem(
        `apv_schedule_unsaved_${selectedTherapistId}`,
        JSON.stringify(draftSchedule)
      );
    } catch {}
  };

  const handleSelectTherapist = (id: string) => {
    if (isDirty && !confirm("You have unsaved schedule changes. Switch practitioner and discard unsaved edits?")) {
      return;
    }
    setSelectedTherapistId(id);
    setErrorMsg(null);
    const source =
      id === "global"
        ? globalSchedule
        : therapistSchedules[id] && therapistSchedules[id].length > 0
          ? therapistSchedules[id]
          : globalSchedule;
    resetScheduleHistory(ensureSchedulePeriodIds(structuredClone(source)));
  };

  const orderedDraftDays = useMemo(() => {
    return ORDERED_DAY_INDEXES.map((dow) => draftSchedule.find((d) => d.dayOfWeek === dow)).filter(
      Boolean
    ) as RecurringScheduleDay[];
  }, [draftSchedule]);

  // Client-side per-day validation & conflict detection
  const dayValidationErrors = useMemo(() => {
    const errs: Record<number, string> = {};
    for (const day of draftSchedule) {
      if (!day.active) continue;
      if (day.slots.length === 0) {
        errs[day.dayOfWeek] = `${day.dayName} is marked active but has no working periods.`;
        continue;
      }
      const parsed = day.slots.map((s) => ({
        startTime: s.startTime,
        endTime: s.endTime,
        startM: parseTimeToMinutes(s.startTime),
        endM: parseTimeToMinutes(s.endTime),
      }));
      let msg = "";
      const pairs = new Set<string>();
      for (const p of parsed) {
        if (p.startM < 0 || p.endM < 0) {
          msg = `${day.dayName}: Enter valid start and end times.`;
          break;
        }
        if (p.startM >= p.endM) {
          msg = `${day.dayName}: Start time (${p.startTime}) must be earlier than end time (${p.endTime}).`;
          break;
        }
        const key = `${p.startTime}-${p.endTime}`;
        if (pairs.has(key)) {
          msg = `${day.dayName}: Duplicate period (${p.startTime}–${p.endTime}) is not allowed.`;
          break;
        }
        pairs.add(key);
        if (p.endM - p.startM < (day.slotDurationMinutes || 60)) {
          msg = `${day.dayName}: Period ${p.startTime}–${p.endTime} is shorter than ${day.slotDurationMinutes} mins.`;
          break;
        }
      }
      if (!msg) {
        const sorted = [...parsed].sort((a, b) => a.startM - b.startM);
        for (let i = 1; i < sorted.length; i++) {
          if (sorted[i].startM < sorted[i - 1].endM) {
            msg = `${day.dayName}: Overlapping periods (${sorted[i - 1].startTime}–${sorted[i - 1].endTime} and ${sorted[i].startTime}–${sorted[i].endTime}).`;
            break;
          }
        }
      }
      if (msg) errs[day.dayOfWeek] = msg;
    }
    return errs;
  }, [draftSchedule]);

  const hasValidationErrors = Object.keys(dayValidationErrors).length > 0;

  const affectedBookings = useMemo(
    () =>
      findConflictingBookingsForSchedule(
        draftSchedule,
        upcomingBookings,
        selectedTherapistId,
        leaveExceptions
      ),
    [draftSchedule, upcomingBookings, selectedTherapistId, leaveExceptions]
  );

  const confirmedConflicts = useMemo(
    () => affectedBookings.filter((b) => b.status === "confirmed"),
    [affectedBookings]
  );

  const changedDaysSummary = useMemo(() => {
    const changes: string[] = [];
    for (const day of orderedDraftDays) {
      const base = savedBaseline.find((b) => b.dayOfWeek === day.dayOfWeek);
      if (!base) continue;
      if (JSON.stringify(day) !== JSON.stringify(base)) {
        const summary = day.active
          ? `${day.dayName}: ${day.slots.map((s) => `${s.startTime}–${s.endTime}`).join(", ")} (${day.slotDurationMinutes}m, ${day.bufferMinutes}m break)`
          : `${day.dayName}: Closed / Off`;
        changes.push(summary);
      }
    }
    return changes;
  }, [orderedDraftDays, savedBaseline]);

  const updateDay = (dayOfWeek: number, patch: Partial<RecurringScheduleDay>) => {
    setErrorMsg(null);
    setDraftSchedule((prev) =>
      prev.map((d) => (d.dayOfWeek === dayOfWeek ? { ...d, ...patch } : d))
    );
  };

  const addWorkingPeriod = (dayOfWeek: number) => {
    setErrorMsg(null);
    const targetDay = draftSchedule.find((d) => d.dayOfWeek === dayOfWeek);
    if (!targetDay) return;

    const suggestion = suggestNextAvailablePeriod(
      targetDay.slots,
      targetDay.slotDurationMinutes || 60
    );
    if (!suggestion) {
      setErrorMsg(
        `${targetDay.dayName}: No non-overlapping time window remains in clinic hours (09:00–21:00). Adjust or remove an existing period first.`
      );
      return;
    }

    setDraftSchedule((prev) =>
      prev.map((d) =>
        d.dayOfWeek === dayOfWeek
          ? { ...d, active: true, slots: [...d.slots, suggestion] }
          : d
      )
    );
  };

  const updatePeriod = (
    dayOfWeek: number,
    periodId: string,
    field: "startTime" | "endTime",
    value: string
  ) => {
    setErrorMsg(null);
    setDraftSchedule((prev) =>
      prev.map((d) => {
        if (d.dayOfWeek !== dayOfWeek) return d;
        return {
          ...d,
          slots: d.slots.map((s) => (s.id === periodId ? { ...s, [field]: value } : s)),
        };
      })
    );
  };

  const removePeriod = (dayOfWeek: number, periodId: string) => {
    setErrorMsg(null);
    setDraftSchedule((prev) =>
      prev.map((d) => {
        if (d.dayOfWeek !== dayOfWeek) return d;
        return {
          ...d,
          slots: d.slots.filter((s) => s.id !== periodId),
        };
      })
    );
  };

  const handleApplyCopyDay = () => {
    if (copySourceDay === null || copyTargets.length === 0) return;
    const source = draftSchedule.find((d) => d.dayOfWeek === copySourceDay);
    if (!source) return;

    setDraftSchedule((prev) =>
      prev.map((d) => {
        if (!copyTargets.includes(d.dayOfWeek)) return d;
        return {
          ...d,
          active: source.active,
          slotDurationMinutes: source.slotDurationMinutes,
          bufferMinutes: source.bufferMinutes,
          slots: source.slots.map((s) => ({
            id: createPeriodId(),
            startTime: s.startTime,
            endTime: s.endTime,
          })),
        };
      })
    );
    showToast(`Copied ${source.dayName} schedule to ${copyTargets.length} day(s).`);
    setCopySourceDay(null);
    setCopyTargets([]);
  };

  const handleSaveDraft = async () => {
    setSavingDraft(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/schedules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_draft",
          therapistId: selectedTherapistId,
          schedule: draftSchedule,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to save schedule draft");
        return;
      }
      setDraftsByTherapist((prev) => ({
        ...prev,
        [selectedTherapistId]: data.draft,
      }));
      showToast("Schedule draft saved to MySQL. You can safely resume it after refresh or logout.");
    } catch {
      setErrorMsg("Network error saving schedule draft.");
    } finally {
      setSavingDraft(false);
    }
  };

  const handleResumeSavedDraft = () => {
    const savedDraft = draftsByTherapist[selectedTherapistId];
    if (!savedDraft || !Array.isArray(savedDraft.payload)) return;
    setDraftSchedule(ensureSchedulePeriodIds(structuredClone(savedDraft.payload)));
    showToast("Resumed saved schedule draft into editor.");
  };

  const handleDiscardSavedDraft = async () => {
    try {
      const res = await fetch(
        `/api/admin/drafts?entityType=schedule&entityId=${encodeURIComponent(selectedTherapistId)}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        setDraftsByTherapist((prev) => {
          const next = { ...prev };
          delete next[selectedTherapistId];
          return next;
        });
        showToast("Saved draft discarded.");
      }
    } catch {
      setErrorMsg("Failed to discard saved draft.");
    }
  };

  const handleSaveSchedule = async (allowPendingConflicts = false) => {
    if (hasValidationErrors) {
      setErrorMsg("Please resolve the highlighted schedule validation errors before saving.");
      return;
    }
    if (confirmedConflicts.length > 0) {
      setErrorMsg(
        `Cannot save: ${confirmedConflicts.length} confirmed appointment(s) would be invalidated.`
      );
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/schedules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          therapistId: selectedTherapistId,
          schedule: draftSchedule,
          allowPendingConflicts,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to save schedule");
        return;
      }
      setReviewSummaryOpen(false);
      try {
        sessionStorage.removeItem(`apv_schedule_unsaved_${selectedTherapistId}`);
      } catch {}
      showToast("Schedule published to MySQL and synchronized with public booking calendar (IST).");
      await loadData(selectedTherapistId);
    } catch {
      setErrorMsg("Network error saving schedule.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leaveDate || !leaveReason.trim()) return;
    setAddingLeave(true);
    setErrorMsg(null);
    try {
      const targetTid =
        leaveScope === "all" || selectedTherapistId === "global" ? "all" : selectedTherapistId;
      const res = await fetch("/api/admin/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: leaveDate,
          reason: leaveReason.trim(),
          therapistId: targetTid,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to add unavailable date");
        return;
      }
      setLeaveDate("");
      setLeaveReason("");
      showToast("Unavailable date / holiday exception added.");
      await loadData(selectedTherapistId);
    } catch {
      setErrorMsg("Network error adding exception.");
    } finally {
      setAddingLeave(false);
    }
  };

  const handleRemoveLeave = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/schedules?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setErrorMsg(data.error || "Failed to remove exception");
        return;
      }
      showToast("Leave exception moved to Recently Deleted (30-day recovery).");
      await loadData(selectedTherapistId);
    } catch {
      setErrorMsg("Network error removing exception.");
    }
  };

  const filteredUpcomingBookings = useMemo(() => {
    if (selectedTherapistId === "global") return upcomingBookings;
    return upcomingBookings.filter((b) => b.therapistId === selectedTherapistId);
  }, [upcomingBookings, selectedTherapistId]);

  const filteredExceptions = useMemo(() => {
    if (selectedTherapistId === "global") return leaveExceptions;
    return leaveExceptions.filter(
      (l) => l.therapistId === selectedTherapistId || l.therapistId === "all"
    );
  }, [leaveExceptions, selectedTherapistId]);

  const activePersistedDraft = draftsByTherapist[selectedTherapistId];

  if (forbidden) {
    return (
      <div className="bg-white rounded-3xl border border-rose-200 p-10 text-center max-w-xl mx-auto mt-10 space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
        <h2 className="text-xl font-bold text-ink">Super Admin Access Required</h2>
        <p className="text-xs text-ink-muted">
          Master therapist schedule configuration is restricted to Super Administrators.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 bg-brand-purple text-white px-5 py-3 rounded-2xl shadow-lg text-xs flex items-center gap-2 border border-brand-orange/40">
          <CheckCircle2 className="w-4 h-4 text-brand-orange" />
          <span>{toast}</span>
        </div>
      )}

      {/* Header & Undo / Redo / Draft / Publish Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-brand-gray pb-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-2xl font-bold text-ink">Therapist Schedule Manager</h2>
            {isDirty && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                Unsaved Changes
              </span>
            )}
          </div>
          <p className="text-xs text-ink-muted mt-1">
            Configure Mon–Sun working periods, break intervals, durations, and holidays in Asia/Kolkata (IST).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canUndo}
            onClick={undo}
            title="Undo last unsaved edit"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-brand-gray bg-white text-xs font-semibold text-ink hover:bg-surface-warm disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={redo}
            title="Redo edit"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-brand-gray bg-white text-xs font-semibold text-ink hover:bg-surface-warm disabled:opacity-40"
          >
            <span>Redo</span>
          </button>
          {isDirty && (
            <button
              type="button"
              onClick={() => {
                try {
                  sessionStorage.removeItem(`apv_schedule_unsaved_${selectedTherapistId}`);
                } catch {}
                discard();
              }}
              className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              Discard Changes
            </button>
          )}
          <button
            type="button"
            disabled={savingDraft || loading}
            onClick={handleSaveDraft}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-brand-purple/30 bg-white text-xs font-semibold text-brand-purple hover:bg-brand-lavender/30 disabled:opacity-50"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{savingDraft ? "Saving Draft..." : "Save Draft"}</span>
          </button>
          <button
            type="button"
            disabled={saving || loading || hasValidationErrors}
            onClick={() => setReviewSummaryOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-purple text-white text-xs font-bold hover:bg-brand-violet transition-colors shadow-sm disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? "Saving..." : "Review & Save Changes"}</span>
          </button>
        </div>
      </div>

      {/* Persistent Draft Banner */}
      {activePersistedDraft && (
        <div className="p-4 rounded-2xl bg-brand-lavender/40 border border-brand-purple/30 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <strong className="text-brand-purple">Saved Draft Available:</strong>{" "}
            <span className="text-ink">
              Saved by {activePersistedDraft.savedByName} on{" "}
              {new Date(activePersistedDraft.updatedAt).toLocaleString()}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResumeSavedDraft}
              className="px-3 py-1.5 rounded-lg bg-brand-purple text-white font-semibold hover:bg-brand-violet"
            >
              Resume Draft
            </button>
            <button
              type="button"
              onClick={handleDiscardSavedDraft}
              className="px-3 py-1.5 rounded-lg border border-brand-gray bg-white text-ink font-semibold hover:bg-surface-warm"
            >
              Discard Draft
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Affected Bookings Warning with Clickable Deep Links */}
      {affectedBookings.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Schedule Impact Notice: {affectedBookings.length} upcoming appointment(s) fall outside your proposed draft timings
                {confirmedConflicts.length > 0
                  ? ` (${confirmedConflicts.length} confirmed — saving is blocked until resolved)`
                  : " (pending approval only)"}.
              </span>
            </div>
            {affectedBookings.length > 1 && (
              <Link
                href={`/admin/bookings?filterIds=${encodeURIComponent(
                  affectedBookings.map((b) => b.id).join(",")
                )}&returnTo=${encodeURIComponent(
                  `/admin/schedules?therapistId=${selectedTherapistId}`
                )}`}
                onClick={preserveUnsavedDraftForNavigation}
                className="px-3 py-1 rounded-lg bg-white border border-amber-300 font-bold text-brand-purple hover:bg-brand-lavender/30"
              >
                View All Affected Appointments ({affectedBookings.length})
              </Link>
            )}
          </div>
          <p className="text-[11px] text-amber-900">
            Click any appointment below to review, reschedule, or cancel it in Bookings. Your unsaved schedule draft is preserved when you return.
          </p>
          <div className="flex flex-col gap-2">
            {affectedBookings.map((b) => (
              <Link
                key={b.id}
                href={`/admin/bookings?bookingId=${encodeURIComponent(b.id)}&returnTo=${encodeURIComponent(
                  `/admin/schedules?therapistId=${selectedTherapistId}`
                )}`}
                onClick={preserveUnsavedDraftForNavigation}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-amber-200 hover:border-brand-purple hover:bg-brand-lavender/20 transition-colors"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-brand-purple underline">
                    {b.bookingReference}
                  </span>
                  <span className="text-ink font-medium">{b.clientName}</span>
                  <span className="text-ink-muted">
                    — {b.date} ({b.timeSlot})
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      b.status === "confirmed"
                        ? "bg-rose-100 text-rose-800 border border-rose-200"
                        : "bg-amber-100 text-amber-800 border border-amber-200"
                    }`}
                  >
                    {b.status === "confirmed" ? "Confirmed (Blocking)" : "Pending"}
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-brand-purple">
                  View Appointment →
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Practitioner Selector */}
      <div className="bg-white rounded-2xl border border-brand-gray p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-xs flex-wrap">
          <Clock className="w-4 h-4 text-brand-purple shrink-0" />
          <label htmlFor="therapist-select" className="font-bold text-ink">
            Select Practitioner / Schedule Scope:
          </label>
          <select
            id="therapist-select"
            value={selectedTherapistId}
            onChange={(e) => handleSelectTherapist(e.target.value)}
            className="px-3 py-2 rounded-xl border border-brand-gray bg-surface-warm font-semibold text-ink"
          >
            <option value="global">Clinic Default Schedule (All Practitioners Fallback)</option>
            {therapists.map((t) => (
              <option key={t.id} value={t.id}>
                {t.displayName} — {t.roleTitle}
              </option>
            ))}
          </select>
        </div>
        <span className="text-[11px] font-mono text-ink-muted">Timezone: Asia/Kolkata (IST)</span>
      </div>

      {loading ? (
        <div className="p-12 text-center text-xs text-ink-muted bg-white rounded-2xl border border-brand-gray">
          Loading practitioner schedules...
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Weekly Editor (Left 2 cols) */}
          <div className="xl:col-span-2 space-y-4">
            <div className="bg-white rounded-2xl border border-brand-gray p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-gray pb-3">
                <h3 className="text-sm font-bold text-ink">
                  Weekly Working Hours &amp; Break Periods (Mon–Sun)
                </h3>
                <span className="text-[11px] text-ink-muted">
                  Add multiple periods per day to leave break gaps between sessions.
                </span>
              </div>

              <div className="space-y-3">
                {orderedDraftDays.map((day) => {
                  const previewSlots = generateCandidateSlotsForDay(
                    day,
                    selectedTherapistId,
                    `dow-${day.dayOfWeek}`
                  );
                  const dayErr = dayValidationErrors[day.dayOfWeek];
                  return (
                    <div
                      key={day.dayOfWeek}
                      className={`p-4 rounded-xl border text-xs space-y-3 ${
                        dayErr
                          ? "border-rose-300 bg-rose-50/40"
                          : day.active
                            ? "border-brand-purple/25 bg-surface-warm/30"
                            : "border-brand-gray bg-gray-50/70 opacity-85"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="flex items-center gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={day.active}
                            onChange={(e) => updateDay(day.dayOfWeek, { active: e.target.checked })}
                            className="w-4 h-4 accent-brand-purple"
                          />
                          <span className="font-bold text-sm text-ink">{day.dayName}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              day.active
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-gray-200 text-gray-600"
                            }`}
                          >
                            {day.active ? `${previewSlots.length} slots` : "Closed / Off"}
                          </span>
                        </label>

                        <div className="flex flex-wrap items-center gap-2.5">
                          {day.active && (
                            <>
                              <div className="flex items-center gap-1">
                                <span className="text-ink-muted">Duration:</span>
                                <select
                                  value={day.slotDurationMinutes}
                                  onChange={(e) =>
                                    updateDay(day.dayOfWeek, {
                                      slotDurationMinutes: Number(e.target.value),
                                    })
                                  }
                                  className="px-2 py-1 rounded-lg border border-brand-gray bg-white"
                                >
                                  <option value={30}>30 mins</option>
                                  <option value={45}>45 mins</option>
                                  <option value={60}>60 mins</option>
                                  <option value={90}>90 mins</option>
                                </select>
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="text-ink-muted">Interval:</span>
                                <select
                                  value={day.bufferMinutes}
                                  onChange={(e) =>
                                    updateDay(day.dayOfWeek, {
                                      bufferMinutes: Number(e.target.value),
                                    })
                                  }
                                  className="px-2 py-1 rounded-lg border border-brand-gray bg-white"
                                >
                                  <option value={0}>0 mins</option>
                                  <option value={10}>10 mins</option>
                                  <option value={15}>15 mins</option>
                                  <option value={30}>30 mins</option>
                                </select>
                              </div>
                              <button
                                type="button"
                                onClick={() => addWorkingPeriod(day.dayOfWeek)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-lavender/50 text-[11px] font-semibold text-brand-purple hover:bg-brand-lavender"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add Period</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCopySourceDay(day.dayOfWeek);
                              setCopyTargets([]);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-brand-gray bg-white text-[11px] font-semibold text-ink-muted hover:text-ink"
                            title="Copy this day's schedule to other days"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </button>
                        </div>
                      </div>

                      {dayErr && (
                        <div className="text-[11px] font-semibold text-rose-700 bg-rose-100/70 px-3 py-1.5 rounded-lg">
                          {dayErr}
                        </div>
                      )}

                      {day.active && (
                        <div className="space-y-2 sm:pl-6">
                          {day.slots.map((period, idx) => {
                            const pid = period.id || `fallback-${day.dayOfWeek}-${idx}`;
                            return (
                              <div key={pid} className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] font-semibold text-ink-muted w-16">
                                  Period {idx + 1}:
                                </span>
                                <input
                                  type="time"
                                  aria-label={`${day.dayName} Period ${idx + 1} start time`}
                                  value={period.startTime}
                                  onChange={(e) =>
                                    updatePeriod(day.dayOfWeek, pid, "startTime", e.target.value)
                                  }
                                  className="px-2.5 py-1.5 rounded-lg border border-brand-gray bg-white"
                                />
                                <span className="text-ink-muted">to</span>
                                <input
                                  type="time"
                                  aria-label={`${day.dayName} Period ${idx + 1} end time`}
                                  value={period.endTime}
                                  onChange={(e) =>
                                    updatePeriod(day.dayOfWeek, pid, "endTime", e.target.value)
                                  }
                                  className="px-2.5 py-1.5 rounded-lg border border-brand-gray bg-white"
                                />
                                <button
                                  type="button"
                                  onClick={() => removePeriod(day.dayOfWeek, pid)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-rose-600 hover:bg-rose-50 text-[11px] font-semibold"
                                  aria-label={`Delete ${day.dayName} Period ${idx + 1}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete</span>
                                </button>
                              </div>
                            );
                          })}
                          {previewSlots.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {previewSlots.map((slot) => (
                                <span
                                  key={`${day.dayOfWeek}-${slot}`}
                                  className="px-2 py-0.5 rounded bg-white border border-brand-gray text-[10px] font-mono text-ink-muted"
                                >
                                  {slot}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: Exceptions & Upcoming Bookings */}
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-brand-gray p-5 space-y-4 text-xs">
              <div className="flex items-center gap-2 border-b border-brand-gray pb-3">
                <Calendar className="w-4 h-4 text-brand-orange" />
                <h3 className="text-sm font-bold text-ink">Leave, Vacation &amp; Holiday Dates</h3>
              </div>

              <form onSubmit={handleAddLeave} className="space-y-3">
                <div>
                  <label className="block font-semibold text-ink mb-1">Unavailable Date *</label>
                  <input
                    type="date"
                    value={leaveDate}
                    onChange={(e) => setLeaveDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-ink mb-1">Reason / Holiday Name *</label>
                  <input
                    type="text"
                    value={leaveReason}
                    onChange={(e) => setLeaveReason(e.target.value)}
                    placeholder="e.g. Clinic Holiday / Annual Leave"
                    className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                    required
                  />
                </div>
                {selectedTherapistId !== "global" && (
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={leaveScope === "selected"}
                        onChange={() => setLeaveScope("selected")}
                      />
                      <span>Selected practitioner only</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={leaveScope === "all"}
                        onChange={() => setLeaveScope("all")}
                      />
                      <span>Entire clinic</span>
                    </label>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={addingLeave}
                  className="w-full py-2 rounded-xl bg-brand-orange text-white font-bold hover:bg-brand-orangeHover transition-colors"
                >
                  {addingLeave ? "Saving..." : "Mark Date Unavailable"}
                </button>
              </form>

              <div className="space-y-2 pt-2 border-t border-brand-gray max-h-56 overflow-y-auto">
                {filteredExceptions.length === 0 ? (
                  <p className="text-ink-muted text-center py-3">No upcoming leave or holiday dates.</p>
                ) : (
                  filteredExceptions.map((ex) => (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-surface-warm border border-brand-gray"
                    >
                      <div>
                        <div className="font-mono font-bold text-ink">{ex.date}</div>
                        <div className="text-[11px] text-ink-muted">
                          {ex.reason} ({ex.therapistId === "all" ? "Clinic-wide" : ex.therapistId})
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveLeave(ex.id)}
                        className="text-rose-600 hover:text-rose-800 p-1"
                        aria-label="Remove exception"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-brand-gray p-5 space-y-3 text-xs">
              <div className="flex items-center gap-2 border-b border-brand-gray pb-3">
                <Calendar className="w-4 h-4 text-brand-purple" />
                <h3 className="text-sm font-bold text-ink">
                  Upcoming Bookings ({filteredUpcomingBookings.length})
                </h3>
              </div>
              <p className="text-[11px] text-ink-muted">
                Confirmed bookings are protected against conflicting schedule edits.
              </p>

              <div className="space-y-2 max-h-72 overflow-y-auto">
                {filteredUpcomingBookings.length === 0 ? (
                  <p className="text-ink-muted text-center py-4">No upcoming appointments scheduled.</p>
                ) : (
                  filteredUpcomingBookings.slice(0, 15).map((b) => (
                    <Link
                      key={b.id}
                      href={`/admin/bookings?bookingId=${encodeURIComponent(b.id)}&returnTo=${encodeURIComponent(
                        `/admin/schedules?therapistId=${selectedTherapistId}`
                      )}`}
                      onClick={preserveUnsavedDraftForNavigation}
                      className="block p-2.5 rounded-xl bg-surface-warm/60 border border-brand-gray hover:border-brand-purple transition-colors space-y-0.5"
                    >
                      <div className="flex justify-between font-bold text-ink">
                        <span>{b.date}</span>
                        <span className="font-mono text-brand-purple underline">
                          {b.bookingReference}
                        </span>
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {b.timeSlot} • {b.therapistName} ({b.status})
                      </div>
                      <div className="text-[11px] text-ink">
                        {b.clientName} ({b.offeringTitle})
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Copy Day Modal */}
      {copySourceDay !== null && (
        <div className="fixed inset-0 bg-ink/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-brand-gray space-y-4 text-xs">
            <h3 className="text-base font-bold text-ink">
              Copy {draftSchedule.find((d) => d.dayOfWeek === copySourceDay)?.dayName} Schedule To:
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {orderedDraftDays
                .filter((d) => d.dayOfWeek !== copySourceDay)
                .map((d) => (
                  <label
                    key={d.dayOfWeek}
                    className="flex items-center gap-2 p-2 rounded-xl border border-brand-gray cursor-pointer hover:bg-surface-warm"
                  >
                    <input
                      type="checkbox"
                      checked={copyTargets.includes(d.dayOfWeek)}
                      onChange={(e) => {
                        setCopyTargets((prev) =>
                          e.target.checked
                            ? [...prev, d.dayOfWeek]
                            : prev.filter((id) => id !== d.dayOfWeek)
                        );
                      }}
                    />
                    <span className="font-semibold text-ink">{d.dayName}</span>
                  </label>
                ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCopySourceDay(null)}
                className="px-4 py-2 rounded-xl border border-brand-gray font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={copyTargets.length === 0}
                onClick={handleApplyCopyDay}
                className="px-4 py-2 rounded-xl bg-brand-purple text-white font-bold disabled:opacity-40"
              >
                Apply Copy
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Review & Confirm Schedule Changes Modal */}
      {reviewSummaryOpen && (
        <div className="fixed inset-0 bg-ink/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-brand-gray space-y-4 text-xs">
            <h3 className="text-base font-bold text-ink">Review Schedule Changes</h3>

            {changedDaysSummary.length === 0 ? (
              <p className="text-ink-muted">No changes detected compared to the currently saved schedule.</p>
            ) : (
              <ul className="space-y-1.5 bg-surface-warm p-3.5 rounded-2xl border border-brand-gray">
                {changedDaysSummary.map((line, i) => (
                  <li key={i} className="text-ink font-medium">
                    • {line}
                  </li>
                ))}
              </ul>
            )}

            {affectedBookings.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 space-y-1">
                <strong>
                  {confirmedConflicts.length > 0
                    ? `Blocked: ${confirmedConflicts.length} confirmed appointment(s) would be invalidated.`
                    : `Warning: ${affectedBookings.length} pending booking request(s) fall outside the new hours.`}
                </strong>
                <p className="text-[11px]">
                  {confirmedConflicts.length > 0
                    ? "Reschedule or cancel confirmed bookings before removing their time slots."
                    : "You may confirm saving if you intend to contact those pending requests."}
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReviewSummaryOpen(false)}
                className="px-4 py-2 rounded-xl border border-brand-gray font-semibold"
              >
                Back to Editor
              </button>
              <button
                type="button"
                disabled={saving || confirmedConflicts.length > 0}
                onClick={() => handleSaveSchedule(affectedBookings.length > 0 && confirmedConflicts.length === 0)}
                className="px-5 py-2 rounded-xl bg-brand-purple text-white font-bold disabled:opacity-40"
              >
                {saving ? "Publishing..." : "Confirm & Save Schedule"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SuperAdminSchedulesPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-xs text-ink-muted">Loading schedule manager...</div>}>
      <SuperAdminSchedulesContent />
    </Suspense>
  );
}

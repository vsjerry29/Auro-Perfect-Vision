"use client";

import React, { useEffect, useMemo, useState } from "react";
import type { Booking, LeaveException, RecurringScheduleDay, Therapist } from "@/lib/types";
import { generateCandidateSlotsForDay } from "@/lib/utils/schedule-slots";
import {
  Calendar,
  Clock,
  Plus,
  Trash2,
  Save,
  AlertCircle,
  CheckCircle2,
  ShieldAlert,
} from "lucide-react";

const ORDERED_DAY_INDEXES = [1, 2, 3, 4, 5, 6, 0]; // Monday through Sunday

export default function SuperAdminSchedulesPage() {
  const [therapists, setTherapists] = useState<Therapist[]>([]);
  const [globalSchedule, setGlobalSchedule] = useState<RecurringScheduleDay[]>([]);
  const [therapistSchedules, setTherapistSchedules] = useState<Record<string, RecurringScheduleDay[]>>({});
  const [leaveExceptions, setLeaveExceptions] = useState<LeaveException[]>([]);
  const [upcomingBookings, setUpcomingBookings] = useState<Booking[]>([]);

  const [selectedTherapistId, setSelectedTherapistId] = useState<string>("global");
  const [draftSchedule, setDraftSchedule] = useState<RecurringScheduleDay[]>([]);

  const [leaveDate, setLeaveDate] = useState("");
  const [leaveReason, setLeaveReason] = useState("");
  const [leaveScope, setLeaveScope] = useState<"selected" | "all">("selected");

  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addingLeave, setAddingLeave] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadData = async () => {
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
      setLeaveExceptions(data.leaveExceptions || []);
      setUpcomingBookings(data.upcomingBookings || []);

      const activeSched =
        selectedTherapistId === "global"
          ? data.globalSchedule || []
          : data.therapistSchedules?.[selectedTherapistId] || data.globalSchedule || [];
      setDraftSchedule(structuredClone(activeSched));
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load schedules");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSelectTherapist = (id: string) => {
    setSelectedTherapistId(id);
    setErrorMsg(null);
    const source =
      id === "global"
        ? globalSchedule
        : therapistSchedules[id] && therapistSchedules[id].length > 0
          ? therapistSchedules[id]
          : globalSchedule;
    setDraftSchedule(structuredClone(source));
  };

  const orderedDraftDays = useMemo(() => {
    return ORDERED_DAY_INDEXES.map((dow) => draftSchedule.find((d) => d.dayOfWeek === dow)).filter(
      Boolean
    ) as RecurringScheduleDay[];
  }, [draftSchedule]);

  const updateDay = (dayOfWeek: number, patch: Partial<RecurringScheduleDay>) => {
    setDraftSchedule((prev) =>
      prev.map((d) => (d.dayOfWeek === dayOfWeek ? { ...d, ...patch } : d))
    );
  };

  const addWorkingPeriod = (dayOfWeek: number) => {
    setDraftSchedule((prev) =>
      prev.map((d) => {
        if (d.dayOfWeek !== dayOfWeek) return d;
        const last = d.slots[d.slots.length - 1];
        const nextStart = last ? "15:00" : "10:30";
        const nextEnd = last ? "20:30" : "13:30";
        return {
          ...d,
          active: true,
          slots: [...d.slots, { startTime: nextStart, endTime: nextEnd }],
        };
      })
    );
  };

  const updatePeriod = (
    dayOfWeek: number,
    index: number,
    field: "startTime" | "endTime",
    value: string
  ) => {
    setDraftSchedule((prev) =>
      prev.map((d) => {
        if (d.dayOfWeek !== dayOfWeek) return d;
        const nextSlots = d.slots.map((s, i) => (i === index ? { ...s, [field]: value } : s));
        return { ...d, slots: nextSlots };
      })
    );
  };

  const removePeriod = (dayOfWeek: number, index: number) => {
    setDraftSchedule((prev) =>
      prev.map((d) => {
        if (d.dayOfWeek !== dayOfWeek) return d;
        return { ...d, slots: d.slots.filter((_, i) => i !== index) };
      })
    );
  };

  const handleSaveSchedule = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/schedules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          therapistId: selectedTherapistId,
          schedule: draftSchedule,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to save schedule");
        return;
      }
      showToast("Schedule saved to MySQL and synchronized with booking calendar (IST).");
      await loadData();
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
      await loadData();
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
      showToast("Leave exception removed.");
      await loadData();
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

  if (forbidden) {
    return (
      <div className="bg-white rounded-3xl border border-rose-200 p-10 text-center max-w-xl mx-auto mt-10 space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
        <h2 className="text-xl font-bold text-ink">Super Admin Access Required</h2>
        <p className="text-xs text-ink-muted">
          Master therapist schedule configuration is restricted to Super Administrators. Therapists may continue managing their personal availability from the Therapist Portal.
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

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-brand-gray pb-4">
        <div>
          <h2 className="text-2xl font-bold text-ink">Therapist Schedule Manager</h2>
          <p className="text-xs text-ink-muted mt-1">
            Configure weekly working hours, break intervals, appointment durations, and holidays in Asia/Kolkata (IST).
          </p>
        </div>

        <button
          type="button"
          disabled={saving || loading}
          onClick={handleSaveSchedule}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-purple text-white text-xs font-bold hover:bg-brand-violet transition-colors shadow-sm disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? "Saving to MySQL..." : "Save Weekly Schedule"}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Practitioner Selector */}
      <div className="bg-white rounded-2xl border border-brand-gray p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-xs">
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
              <h3 className="text-sm font-bold text-ink border-b border-brand-gray pb-3">
                Weekly Working Hours &amp; Break Periods (Mon–Sun)
              </h3>

              <div className="space-y-3">
                {orderedDraftDays.map((day) => {
                  const previewSlots = generateCandidateSlotsForDay(day);
                  return (
                    <div
                      key={day.dayOfWeek}
                      className={`p-4 rounded-xl border text-xs space-y-3 ${
                        day.active
                          ? "border-brand-purple/25 bg-surface-warm/30"
                          : "border-brand-gray bg-gray-50/70 opacity-80"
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

                        {day.active && (
                          <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-1.5">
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
                            <div className="flex items-center gap-1.5">
                              <span className="text-ink-muted">Break/Interval:</span>
                              <select
                                value={day.bufferMinutes}
                                onChange={(e) =>
                                  updateDay(day.dayOfWeek, { bufferMinutes: Number(e.target.value) })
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
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-purple hover:underline"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add Period</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {day.active && (
                        <div className="space-y-2 pl-6">
                          {day.slots.map((period, idx) => (
                            <div key={idx} className="flex flex-wrap items-center gap-2">
                              <span className="text-[11px] text-ink-muted w-16">
                                Period {idx + 1}:
                              </span>
                              <input
                                type="time"
                                value={period.startTime}
                                onChange={(e) =>
                                  updatePeriod(day.dayOfWeek, idx, "startTime", e.target.value)
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-brand-gray bg-white"
                              />
                              <span className="text-ink-muted">to</span>
                              <input
                                type="time"
                                value={period.endTime}
                                onChange={(e) =>
                                  updatePeriod(day.dayOfWeek, idx, "endTime", e.target.value)
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-brand-gray bg-white"
                              />
                              {day.slots.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => removePeriod(day.dayOfWeek, idx)}
                                  className="text-rose-600 hover:text-rose-800 p-1"
                                  aria-label="Remove working period"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                          {previewSlots.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {previewSlots.map((slot) => (
                                <span
                                  key={slot}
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
            {/* Mark Specific Dates Unavailable / Holidays */}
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

            {/* Upcoming Bookings Protection Preview */}
            <div className="bg-white rounded-2xl border border-brand-gray p-5 space-y-3 text-xs">
              <div className="flex items-center gap-2 border-b border-brand-gray pb-3">
                <Calendar className="w-4 h-4 text-brand-purple" />
                <h3 className="text-sm font-bold text-ink">
                  Upcoming Bookings ({filteredUpcomingBookings.length})
                </h3>
              </div>
              <p className="text-[11px] text-ink-muted">
                Review active appointments before modifying availability. Existing bookings are always preserved.
              </p>

              <div className="space-y-2 max-h-72 overflow-y-auto">
                {filteredUpcomingBookings.length === 0 ? (
                  <p className="text-ink-muted text-center py-4">No upcoming appointments scheduled.</p>
                ) : (
                  filteredUpcomingBookings.slice(0, 15).map((b) => (
                    <div
                      key={b.id}
                      className="p-2.5 rounded-xl bg-surface-warm/60 border border-brand-gray space-y-0.5"
                    >
                      <div className="flex justify-between font-bold text-ink">
                        <span>{b.date}</span>
                        <span className="font-mono text-brand-purple">{b.bookingReference}</span>
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {b.timeSlot} • {b.therapistName}
                      </div>
                      <div className="text-[11px] text-ink">
                        {b.clientName} ({b.offeringTitle})
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

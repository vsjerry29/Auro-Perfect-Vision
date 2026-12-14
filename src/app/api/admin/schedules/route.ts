import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  getEffectiveTherapists,
  getEffectiveWeeklySchedule,
  getEffectiveTherapistScheduleMap,
  saveEffectiveWeeklySchedule,
  getEffectiveLeaveExceptions,
  addEffectiveLeaveException,
  removeEffectiveLeaveException,
  getEffectiveBookings,
  logEffectiveAuditEvent,
} from "@/lib/server/cms";
import {
  ensureSchedulePeriodIds,
  findConflictingBookingsForSchedule,
  validateWeeklySchedule,
} from "@/lib/utils/schedule-slots";
import {
  discardAdminDraft,
  getAdminDraft,
  moveRecordToTrash,
  saveAdminDraft,
} from "@/lib/server/admin-recovery";

export async function GET() {
  const session = await getCurrentStaffSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "super_admin") {
    return NextResponse.json(
      { error: "Forbidden: Only Super Administrators can manage master therapist schedules." },
      { status: 403 }
    );
  }

  try {
    const [therapists, globalScheduleRaw, leaveExceptions, allBookings, globalDraft] =
      await Promise.all([
        getEffectiveTherapists(true),
        getEffectiveWeeklySchedule("global"),
        getEffectiveLeaveExceptions(),
        getEffectiveBookings(),
        getAdminDraft("schedule", "global"),
      ]);

    const activeTherapists = therapists.filter((t) => !t.isArchived);
    const therapistSchedulesRaw = await getEffectiveTherapistScheduleMap(
      activeTherapists.map((t) => t.id)
    );

    const globalSchedule = ensureSchedulePeriodIds(globalScheduleRaw);
    const therapistSchedules: Record<string, typeof globalSchedule> = {};
    const draftsByTherapist: Record<string, unknown> = {};
    if (globalDraft) draftsByTherapist["global"] = globalDraft;

    for (const t of activeTherapists) {
      therapistSchedules[t.id] = ensureSchedulePeriodIds(therapistSchedulesRaw[t.id] || globalSchedule);
      const tDraft = await getAdminDraft("schedule", t.id);
      if (tDraft) draftsByTherapist[t.id] = tDraft;
    }

    const todayIst = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const upcomingBookings = allBookings
      .filter((b) => b.status !== "cancelled" && b.date >= todayIst)
      .sort((a, b) => (a.date + a.timeSlot).localeCompare(b.date + b.timeSlot));

    return NextResponse.json({
      therapists: activeTherapists,
      globalSchedule,
      therapistSchedules,
      draftsByTherapist,
      leaveExceptions,
      upcomingBookings,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load therapist schedules";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "super_admin") {
    return NextResponse.json(
      { error: "Forbidden: Only Super Administrators can modify therapist schedules." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const therapistId =
      typeof body.therapistId === "string" && body.therapistId.trim()
        ? body.therapistId.trim()
        : "global";

    // Support saving a persistent schedule draft without publishing live
    if (body.action === "save_draft") {
      const draft = await saveAdminDraft({
        entityType: "schedule",
        entityId: therapistId,
        title: `Schedule Draft (${therapistId})`,
        payload: body.schedule,
        staff: {
          userId: session.userId,
          email: session.email,
          fullName: session.fullName,
        },
      });
      return NextResponse.json({ success: true, draft });
    }

    const validatedSchedule = validateWeeklySchedule(body.schedule);

    // Protect existing upcoming confirmed/pending appointments from invalidating schedule changes
    const todayIst = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const [allBookings, leaveExceptions] = await Promise.all([
      getEffectiveBookings(),
      getEffectiveLeaveExceptions(),
    ]);
    const upcomingBookings = allBookings.filter(
      (b) => b.status !== "cancelled" && b.date >= todayIst
    );
    const conflicts = findConflictingBookingsForSchedule(
      validatedSchedule,
      upcomingBookings,
      therapistId,
      leaveExceptions
    );
    const confirmedConflicts = conflicts.filter((b) => b.status === "confirmed");

    if (confirmedConflicts.length > 0) {
      return NextResponse.json(
        {
          error: `Cannot save schedule: ${confirmedConflicts.length} confirmed appointment(s) fall outside the proposed hours. Reschedule or cancel those appointments first.`,
          affectedBookings: confirmedConflicts.map((b) => ({
            bookingReference: b.bookingReference,
            clientName: b.clientName,
            date: b.date,
            timeSlot: b.timeSlot,
            status: b.status,
          })),
        },
        { status: 409 }
      );
    }

    if (conflicts.length > 0 && body.allowPendingConflicts !== true) {
      return NextResponse.json(
        {
          error: `${conflicts.length} pending booking request(s) fall outside the proposed hours. Review affected bookings or confirm override.`,
          affectedBookings: conflicts.map((b) => ({
            bookingReference: b.bookingReference,
            clientName: b.clientName,
            date: b.date,
            timeSlot: b.timeSlot,
            status: b.status,
          })),
          requiresConfirmation: true,
        },
        { status: 409 }
      );
    }

    // Snapshot any removed working periods into Recently Deleted for 30-day recovery
    const previousSchedule = ensureSchedulePeriodIds(
      await getEffectiveWeeklySchedule(therapistId)
    );
    const nextPeriodIds = new Set(
      validatedSchedule.flatMap((d) => d.slots.map((s) => s.id).filter(Boolean))
    );
    for (const prevDay of previousSchedule) {
      for (const prevPeriod of prevDay.slots) {
        if (prevPeriod.id && !nextPeriodIds.has(prevPeriod.id)) {
          await moveRecordToTrash({
            entityType: "schedule_period",
            entityId: prevPeriod.id,
            itemName: `${prevDay.dayName} ${prevPeriod.startTime}–${prevPeriod.endTime}`,
            categoryLabel: "Schedule Period",
            payload: {
              therapistId,
              dayOfWeek: prevDay.dayOfWeek,
              period: prevPeriod,
            },
            dependencies: { therapistId, dayName: prevDay.dayName },
            staff: {
              userId: session.userId,
              email: session.email,
              fullName: session.fullName,
            },
          });
        }
      }
    }

    const saved = await saveEffectiveWeeklySchedule(validatedSchedule, therapistId);
    await discardAdminDraft("schedule", therapistId, {
      userId: session.userId,
      email: session.email,
      fullName: session.fullName,
    });

    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: "THERAPIST_SCHEDULE_UPDATED",
      entityType: "WeeklySchedule",
      entityId: therapistId,
      details: {
        therapistId,
        activeDays: saved.filter((d) => d.active).map((d) => d.dayName),
      },
    });

    return NextResponse.json({ success: true, therapistId, schedule: saved });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save schedule";
    const status =
      message.includes("Invalid") ||
      message.includes("Overlapping") ||
      message.includes("Duplicate") ||
      message.includes("Start time") ||
      message.includes("shorter") ||
      message.includes("must be")
        ? 400
        : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "super_admin") {
    return NextResponse.json(
      { error: "Forbidden: Only Super Administrators can add holiday or leave exceptions." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const date = typeof body.date === "string" ? body.date.trim() : "";
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const therapistId =
      typeof body.therapistId === "string" && body.therapistId.trim()
        ? body.therapistId.trim()
        : "all";

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: "Valid date (YYYY-MM-DD) is required." }, { status: 400 });
    }
    if (!reason) {
      return NextResponse.json({ error: "Reason for unavailability / holiday is required." }, { status: 400 });
    }

    const allBookings = await getEffectiveBookings();
    const confirmedOnDate = allBookings.filter(
      (b) =>
        b.date === date &&
        b.status === "confirmed" &&
        (therapistId === "all" || b.therapistId === therapistId)
    );
    if (confirmedOnDate.length > 0) {
      return NextResponse.json(
        {
          error: `Cannot mark ${date} unavailable: ${confirmedOnDate.length} confirmed appointment(s) exist on this date.`,
          affectedBookings: confirmedOnDate.map((b) => ({
            bookingReference: b.bookingReference,
            clientName: b.clientName,
            date: b.date,
            timeSlot: b.timeSlot,
          })),
        },
        { status: 409 }
      );
    }

    const exception = await addEffectiveLeaveException(date, reason, therapistId);

    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: "THERAPIST_LEAVE_ADDED",
      entityType: "LeaveException",
      entityId: exception.id,
      details: { date, reason, therapistId },
    });

    return NextResponse.json({ success: true, exception }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to add leave exception";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "super_admin") {
    return NextResponse.json(
      { error: "Forbidden: Only Super Administrators can remove leave exceptions." },
      { status: 403 }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const id = (searchParams.get("id") || "").trim();
    if (!id) {
      return NextResponse.json({ error: "Exception ID is required." }, { status: 400 });
    }

    const exceptions = await getEffectiveLeaveExceptions();
    const target = exceptions.find((l) => l.id === id);
    if (target) {
      await moveRecordToTrash({
        entityType: "leave_exception",
        entityId: target.id,
        itemName: `${target.date} — ${target.reason}`,
        categoryLabel: "Holiday / Leave Exception",
        payload: target,
        dependencies: { therapistId: target.therapistId },
        staff: {
          userId: session.userId,
          email: session.email,
          fullName: session.fullName,
        },
      });
    }

    await removeEffectiveLeaveException(id);

    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: "THERAPIST_LEAVE_REMOVED",
      entityType: "LeaveException",
      entityId: id,
    });

    return NextResponse.json({ success: true, recoverableInTrash: Boolean(target) });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to remove leave exception";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

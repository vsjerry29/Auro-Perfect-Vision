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
import { validateWeeklySchedule } from "@/lib/utils/schedule-slots";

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
    const [therapists, globalSchedule, leaveExceptions, allBookings] = await Promise.all([
      getEffectiveTherapists(true),
      getEffectiveWeeklySchedule("global"),
      getEffectiveLeaveExceptions(),
      getEffectiveBookings(),
    ]);

    const activeTherapists = therapists.filter((t) => !t.isArchived);
    const therapistSchedules = await getEffectiveTherapistScheduleMap(
      activeTherapists.map((t) => t.id)
    );

    const todayIst = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const upcomingBookings = allBookings
      .filter((b) => b.status !== "cancelled" && b.date >= todayIst)
      .sort((a, b) => (a.date + a.timeSlot).localeCompare(b.date + b.timeSlot));

    return NextResponse.json({
      therapists: activeTherapists,
      globalSchedule,
      therapistSchedules,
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

    const validatedSchedule = validateWeeklySchedule(body.schedule);
    const saved = await saveEffectiveWeeklySchedule(validatedSchedule, therapistId);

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

    await removeEffectiveLeaveException(id);

    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: "THERAPIST_LEAVE_REMOVED",
      entityType: "LeaveException",
      entityId: id,
    });

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to remove leave exception";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

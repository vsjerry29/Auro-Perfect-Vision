import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import { getEffectiveWeeklySchedule, saveEffectiveWeeklySchedule } from "@/lib/server/cms";
import { validateWeeklySchedule } from "@/lib/utils/schedule-slots";

export async function GET() {
  const session = await getCurrentStaffSession();
  if (
    !session ||
    (session.role !== "therapist" && session.role !== "admin" && session.role !== "super_admin")
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const scopeId =
    session.role === "therapist" && session.therapistId ? session.therapistId : "global";
  const schedule = await getEffectiveWeeklySchedule(scopeId);
  return NextResponse.json({ schedule, therapistId: scopeId });
}

export async function PUT(request: Request) {
  const session = await getCurrentStaffSession();
  if (
    !session ||
    (session.role !== "therapist" && session.role !== "admin" && session.role !== "super_admin")
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const validated = validateWeeklySchedule(body.schedule);
    const scopeId =
      session.role === "therapist" && session.therapistId ? session.therapistId : "global";

    const saved = await saveEffectiveWeeklySchedule(validated, scopeId);
    return NextResponse.json({ success: true, schedule: saved, therapistId: scopeId });
  } catch (err: any) {
    const status =
      err?.message?.includes("Invalid") ||
      err?.message?.includes("Overlapping") ||
      err?.message?.includes("Duplicate") ||
      err?.message?.includes("Start time")
        ? 400
        : 500;
    return NextResponse.json(
      { error: err.message || "Server error saving schedule" },
      { status }
    );
  }
}

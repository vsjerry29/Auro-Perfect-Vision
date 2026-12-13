import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import { getEffectiveWeeklySchedule, saveEffectiveWeeklySchedule } from "@/lib/server/cms";

export async function GET() {
  const session = await getCurrentStaffSession();
  if (
    !session ||
    (session.role !== "therapist" && session.role !== "admin" && session.role !== "super_admin")
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const schedule = await getEffectiveWeeklySchedule();
  return NextResponse.json({ schedule });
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
    if (!Array.isArray(body.schedule)) {
      return NextResponse.json({ error: "Schedule array required" }, { status: 400 });
    }

    const saved = await saveEffectiveWeeklySchedule(body.schedule);
    return NextResponse.json({ success: true, schedule: saved });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Server error saving schedule" },
      { status: 500 }
    );
  }
}

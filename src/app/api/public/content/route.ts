import { NextResponse } from "next/server";
import {
  getEffectiveOfferings,
  getEffectiveTherapists,
  getEffectiveBlogPosts,
  getEffectiveSiteContent,
  getEffectiveIntakeTemplates,
  getEffectiveWeeklySchedule,
  getEffectiveTherapistScheduleMap,
  getEffectiveLeaveExceptions,
  getEffectiveBookings,
} from "@/lib/server/cms";

export const dynamic = "force-dynamic";

export async function GET() {
  const [
    offerings,
    therapists,
    blogs,
    siteContent,
    intakeTemplates,
    weeklySchedule,
    leaveExceptions,
    allBookings,
  ] = await Promise.all([
    getEffectiveOfferings(false),
    getEffectiveTherapists(false),
    getEffectiveBlogPosts(false),
    getEffectiveSiteContent(),
    getEffectiveIntakeTemplates(),
    getEffectiveWeeklySchedule(),
    getEffectiveLeaveExceptions(),
    getEffectiveBookings(),
  ]);

  // Sanitized occupied slot pairs only (never expose client PII publicly)
  const bookedSlots = allBookings
    .filter((b) => b.status !== "cancelled" && (b.status as string) !== "draft")
    .map((b) => ({
      therapistId: b.therapistId,
      date: b.date,
      timeSlot: b.timeSlot,
    }));

  const therapistSchedules = await getEffectiveTherapistScheduleMap(
    therapists.map((t) => t.id)
  );

  return NextResponse.json({
    offerings,
    therapists,
    blogs,
    siteContent,
    intakeTemplates,
    weeklySchedule,
    therapistSchedules,
    leaveExceptions,
    bookedSlots,
  });
}

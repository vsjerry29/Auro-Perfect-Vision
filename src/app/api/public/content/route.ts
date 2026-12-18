import { NextResponse } from "next/server";
import {
  getEffectiveOfferings,
  getEffectiveServiceCategories,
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
    categories,
    therapists,
    blogs,
    siteContent,
    intakeTemplates,
    weeklySchedule,
    leaveExceptions,
    allBookings,
  ] = await Promise.all([
    getEffectiveOfferings(false),
    getEffectiveServiceCategories(),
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

  // Only expose categories that actually have at least one published service, preserving sort_order
  const publishedCountByCat = new Map<string, number>();
  for (const o of offerings) {
    if (o.isPublished === false) continue;
    const key = (o.category || "Uncategorized").trim().toLowerCase();
    publishedCountByCat.set(key, (publishedCountByCat.get(key) || 0) + 1);
  }
  const activeCategories = categories.filter(
    (c) => (publishedCountByCat.get(c.name.trim().toLowerCase()) || 0) > 0
  );

  return NextResponse.json({
    offerings,
    categories: activeCategories,
    allCategories: categories,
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

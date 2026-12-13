import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import { getEffectiveBookings, getEffectiveTherapists } from "@/lib/server/cms";

export async function GET(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const therapistId = searchParams.get("therapistId") || undefined;
    const month = searchParams.get("month") || undefined;

    let [bookings, therapists] = await Promise.all([
      getEffectiveBookings(),
      getEffectiveTherapists(true),
    ]);

    if (session.role === "therapist") {
      const myTherapistId = session.therapistId || "therapist-1";
      bookings = bookings.filter((b) => b.therapistId === myTherapistId);
    } else if (therapistId && therapistId !== "all") {
      bookings = bookings.filter((b) => b.therapistId === therapistId);
    }

    if (month) {
      bookings = bookings.filter((b) => b.date.startsWith(month));
    }

    return NextResponse.json({
      bookings,
      therapists,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load calendar data" },
      { status: 500 }
    );
  }
}

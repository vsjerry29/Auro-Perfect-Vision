import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  getEffectiveTherapists,
  getEffectiveBookings,
  saveEffectiveTherapist,
  archiveEffectiveTherapist,
  reactivateEffectiveTherapist,
  logEffectiveAuditEvent,
} from "@/lib/server/cms";
import { isMySQLConfigured } from "@/lib/server/mysql";
import * as db from "@/lib/server/mysql-db";

function revalidateTeamPages() {
  try {
    revalidatePath("/", "page");
    revalidatePath("/team", "page");
  } catch {}
}

export async function GET() {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const [therapists, allBookings] = await Promise.all([
      getEffectiveTherapists(true),
      getEffectiveBookings(),
    ]);
    const today = new Date().toISOString().split("T")[0];

    const enriched = therapists.map((t) => {
      const upcoming = allBookings.filter(
        (b) => b.therapistId === t.id && b.status !== "cancelled" && b.date >= today
      );
      return {
        ...t,
        upcomingBookingsCount: upcoming.length,
      };
    });

    return NextResponse.json({ therapists: enriched });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load team profiles" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    if (!body.displayName) {
      return NextResponse.json({ error: "Display name is required" }, { status: 400 });
    }

    const saved = await saveEffectiveTherapist(body);
    revalidateTeamPages();

    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: body.id ? "THERAPIST_UPDATED" : "THERAPIST_CREATED",
      entityType: "Therapist",
      entityId: saved.id,
      details: { displayName: saved.displayName },
    });

    return NextResponse.json({ success: true, therapist: saved });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Server error saving practitioner profile" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { id, force, reassignToTherapistId } = body;

    if (!id) {
      return NextResponse.json({ error: "Therapist ID is required." }, { status: 400 });
    }

    const result = await archiveEffectiveTherapist(id, { force, reassignToTherapistId });

    if (!result.success) {
      return NextResponse.json(
        {
          error: result.message,
          blockedByBookings: result.blockedByBookings,
          upcomingCount: result.upcomingCount,
          upcomingBookings: result.upcomingBookings,
        },
        { status: 409 }
      );
    }

    if (result.therapist) {
      const { moveRecordToTrash } = await import("@/lib/server/admin-recovery");
      await moveRecordToTrash({
        entityType: "therapist",
        entityId: result.therapist.id,
        itemName: result.therapist.displayName,
        categoryLabel: "Practitioner Profile",
        payload: result.therapist,
        dependencies: { reassignToTherapistId },
        staff: {
          userId: session.userId,
          email: session.email,
          fullName: session.fullName,
        },
      });
    }

    revalidateTeamPages();
    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: "THERAPIST_ARCHIVED",
      entityType: "Therapist",
      entityId: id,
      details: { reassignToTherapistId, force },
    });

    return NextResponse.json({
      success: true,
      message: "Therapist archived safely. Historical clinical records preserved.",
      therapist: result.therapist,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to remove therapist" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { id, action, reassignToTherapistId, force } = body;

    if (!id) {
      return NextResponse.json({ error: "Therapist ID is required" }, { status: 400 });
    }

    if (action === "reactivate") {
      const result = await reactivateEffectiveTherapist(id);
      if (!result.success) {
        return NextResponse.json({ error: result.message }, { status: 404 });
      }
      revalidateTeamPages();
      await logEffectiveAuditEvent({
        staffId: session.userId,
        staffEmail: session.email,
        staffName: session.fullName,
        action: "THERAPIST_REACTIVATED",
        entityType: "Therapist",
        entityId: id,
      });
      return NextResponse.json({ success: true, therapist: result.therapist });
    }

    if (action === "archive") {
      const result = await archiveEffectiveTherapist(id, { force, reassignToTherapistId });
      if (!result.success) {
        return NextResponse.json(
          {
            error: result.message,
            blockedByBookings: result.blockedByBookings,
            upcomingCount: result.upcomingCount,
          },
          { status: 409 }
        );
      }
      revalidateTeamPages();
      return NextResponse.json({ success: true, therapist: result.therapist });
    }

    if (action === "reassign") {
      if (!reassignToTherapistId) {
        return NextResponse.json({ error: "Target therapist ID required" }, { status: 400 });
      }
      const therapists = await getEffectiveTherapists(true);
      const targetTherapist = therapists.find((t) => t.id === reassignToTherapistId);
      if (!targetTherapist) {
        return NextResponse.json({ error: "Target therapist not found" }, { status: 404 });
      }
      const bookings = await getEffectiveBookings();
      const today = new Date().toISOString().split("T")[0];
      let count = 0;
      for (const b of bookings) {
        if (b.therapistId === id && b.status !== "cancelled" && b.date >= today) {
          const updated = {
            ...b,
            therapistId: targetTherapist.id,
            therapistName: targetTherapist.displayName,
          };
          if (isMySQLConfigured()) {
            await db.dbSaveBooking(updated);
          }
          count++;
        }
      }
      return NextResponse.json({ success: true, count });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Server error" }, { status: 500 });
  }
}

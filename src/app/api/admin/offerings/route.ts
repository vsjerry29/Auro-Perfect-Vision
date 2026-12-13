import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  getEffectiveOfferings,
  saveEffectiveOffering,
  duplicateEffectiveOffering,
  deleteEffectiveOffering,
  logEffectiveAuditEvent,
} from "@/lib/server/cms";
import { moveRecordToTrash } from "@/lib/server/admin-recovery";

function revalidateServicePages(slug?: string) {
  try {
    revalidatePath("/", "page");
    revalidatePath("/therapies", "page");
    if (slug) revalidatePath(`/therapies/${slug}`, "page");
  } catch {}
}

export async function GET() {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const offerings = await getEffectiveOfferings(true);
    return NextResponse.json({ offerings });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load offerings from database" },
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
    const { action, id, ...offeringData } = body;

    if (action === "duplicate" && id) {
      const duplicated = await duplicateEffectiveOffering(id);
      if (!duplicated) {
        return NextResponse.json({ error: "Offering not found" }, { status: 404 });
      }
      revalidateServicePages(duplicated.slug);
      return NextResponse.json({ success: true, offering: duplicated });
    }

    if (!offeringData.title) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    const saved = await saveEffectiveOffering(offeringData);
    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: offeringData.id ? "OFFERING_UPDATED" : "OFFERING_CREATED",
      entityType: "Offering",
      entityId: saved.id,
      details: { title: saved.title },
    });
    revalidateServicePages(saved.slug);
    return NextResponse.json({ success: true, offering: saved });
  } catch (err: any) {
    console.error("Save offering error:", err);
    return NextResponse.json(
      { error: err.message || "Server error saving offering" },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    if (!body.id || !body.title) {
      return NextResponse.json({ error: "ID and Title are required" }, { status: 400 });
    }

    const updated = await saveEffectiveOffering(body);
    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: "OFFERING_UPDATED",
      entityType: "Offering",
      entityId: updated.id,
      details: { title: updated.title },
    });
    revalidateServicePages(updated.slug);
    return NextResponse.json({ success: true, offering: updated });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Server error updating offering" },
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
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "ID is required" }, { status: 400 });
    }

    const offerings = await getEffectiveOfferings(true);
    const target = offerings.find((o) => o.id === id);
    if (!target) {
      return NextResponse.json({ error: "Offering not found" }, { status: 404 });
    }

    await moveRecordToTrash({
      entityType: "offering",
      entityId: target.id,
      itemName: target.title,
      categoryLabel: "Service / Therapy",
      payload: target,
      dependencies: {
        slug: target.slug,
        assignedTherapistIds: target.assignedTherapistIds,
      },
      staff: {
        userId: session.userId,
        email: session.email,
        fullName: session.fullName,
      },
    });

    const success = await deleteEffectiveOffering(id);
    revalidateServicePages(target.slug);
    return NextResponse.json({ success, recoverableInTrash: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Server error deleting offering" },
      { status: 500 }
    );
  }
}

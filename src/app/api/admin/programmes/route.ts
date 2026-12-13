import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  getEffectiveProgrammes,
  saveEffectiveProgramme,
  duplicateEffectiveProgramme,
  deleteEffectiveProgramme,
  logEffectiveAuditEvent,
} from "@/lib/server/cms";
import { moveRecordToTrash } from "@/lib/server/admin-recovery";

export async function GET() {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const programmes = await getEffectiveProgrammes(true);
    return NextResponse.json({ programmes });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load programmes from database" },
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
    const { action, id, ...progData } = body;

    if (action === "duplicate" && id) {
      const duplicated = await duplicateEffectiveProgramme(id);
      if (!duplicated) {
        return NextResponse.json({ error: "Programme not found" }, { status: 404 });
      }
      await logEffectiveAuditEvent({
        staffId: session.userId,
        staffEmail: session.email,
        staffName: session.fullName,
        action: "PROGRAMME_DUPLICATED",
        entityType: "Programme",
        entityId: duplicated.id,
      });
      return NextResponse.json({ success: true, programme: duplicated });
    }

    if (!progData.title) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    const saved = await saveEffectiveProgramme(progData);
    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: progData.id ? "PROGRAMME_UPDATED" : "PROGRAMME_CREATED",
      entityType: "Programme",
      entityId: saved.id,
      details: { title: saved.title, isPublished: saved.isPublished },
    });
    try {
      revalidatePath("/", "page");
      revalidatePath("/therapies", "page");
    } catch {}

    return NextResponse.json({ success: true, programme: saved });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to save programme" },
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
    if (!body.id) {
      return NextResponse.json({ error: "Programme ID required" }, { status: 400 });
    }

    const saved = await saveEffectiveProgramme(body);
    try {
      revalidatePath("/", "page");
      revalidatePath("/therapies", "page");
    } catch {}
    return NextResponse.json({ success: true, programme: saved });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to update programme" },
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
      return NextResponse.json({ error: "Programme ID required" }, { status: 400 });
    }

    const progs = await getEffectiveProgrammes(true);
    const target = progs.find((p) => p.id === id);
    if (!target) {
      return NextResponse.json({ error: "Programme not found" }, { status: 404 });
    }

    await moveRecordToTrash({
      entityType: "programme",
      entityId: target.id,
      itemName: target.title,
      categoryLabel: "Flagship Programme",
      payload: target,
      dependencies: { slug: target.slug },
      staff: {
        userId: session.userId,
        email: session.email,
        fullName: session.fullName,
      },
    });

    await deleteEffectiveProgramme(id);
    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: "PROGRAMME_DELETED",
      entityType: "Programme",
      entityId: id,
    });
    try {
      revalidatePath("/", "page");
      revalidatePath("/therapies", "page");
    } catch {}

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to delete programme" },
      { status: 500 }
    );
  }
}

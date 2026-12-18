import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  getEffectiveOfferings,
  saveEffectiveOffering,
  duplicateEffectiveOffering,
  deleteEffectiveOffering,
  getEffectiveServiceCategories,
  ensureUncategorizedCategory,
  UNCATEGORIZED_CATEGORY_NAME,
  logEffectiveAuditEvent,
} from "@/lib/server/cms";
import { moveRecordToTrash } from "@/lib/server/admin-recovery";

async function resolveValidCategory(rawCategory: unknown): Promise<{ ok: true; category: string } | { ok: false; error: string }> {
  await ensureUncategorizedCategory();
  const categories = await getEffectiveServiceCategories();
  const trimmed = typeof rawCategory === "string" ? rawCategory.trim() : "";
  if (!trimmed) {
    return { ok: true, category: UNCATEGORIZED_CATEGORY_NAME };
  }
  const match = categories.find(
    (c) =>
      c.name.trim().toLowerCase() === trimmed.toLowerCase() ||
      c.slug.trim().toLowerCase() === trimmed.toLowerCase() ||
      c.id === trimmed
  );
  if (!match) {
    return { ok: false, error: `Invalid or unknown category "${trimmed}". Please select an existing category.` };
  }
  return { ok: true, category: match.name };
}

function revalidateServicePages(slug?: string) {
  try {
    revalidatePath("/", "page");
    revalidatePath("/therapies", "page");
    revalidatePath("/book", "page");
    if (slug) {
      revalidatePath(`/therapies/${slug}`, "page");
      revalidatePath(`/book/${slug}`, "page");
    }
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

    const catCheck = await resolveValidCategory(offeringData.category);
    if (!catCheck.ok) {
      return NextResponse.json({ error: catCheck.error }, { status: 400 });
    }

    const saved = await saveEffectiveOffering({ ...offeringData, category: catCheck.category });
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

    const catCheck = await resolveValidCategory(body.category);
    if (!catCheck.ok) {
      return NextResponse.json({ error: catCheck.error }, { status: 400 });
    }

    const updated = await saveEffectiveOffering({ ...body, category: catCheck.category });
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

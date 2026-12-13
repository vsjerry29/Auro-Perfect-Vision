import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  listTrashItems,
  restoreTrashItem,
  permanentlyDeleteTrashItem,
} from "@/lib/server/admin-recovery";

export async function GET() {
  const session = await getCurrentStaffSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "super_admin") {
    return NextResponse.json(
      { error: "Forbidden: Only Super Administrators can access Recently Deleted records." },
      { status: 403 }
    );
  }

  try {
    const items = await listTrashItems();
    return NextResponse.json({ items });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load Recently Deleted items";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "super_admin") {
    return NextResponse.json(
      { error: "Forbidden: Only Super Administrators can restore deleted records." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const trashId = typeof body.trashId === "string" ? body.trashId.trim() : "";
    if (!trashId) {
      return NextResponse.json({ error: "trashId is required." }, { status: 400 });
    }

    const result = await restoreTrashItem(trashId, {
      userId: session.userId,
      email: session.email,
      fullName: session.fullName,
    });

    return NextResponse.json({ success: true, restoredItem: result.restoredItem });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to restore item";
    if (message.startsWith("TRASH_NOT_FOUND:")) {
      return NextResponse.json({ error: message.replace("TRASH_NOT_FOUND:", "").trim() }, { status: 404 });
    }
    if (message.startsWith("RESTORE_CONFLICT:") || message.includes("Overlapping") || message.includes("Duplicate")) {
      return NextResponse.json({ error: message.replace("RESTORE_CONFLICT:", "").trim() }, { status: 409 });
    }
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
      { error: "Forbidden: Only Super Administrators can permanently delete records." },
      { status: 403 }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const trashId = (searchParams.get("trashId") || "").trim();
    if (!trashId) {
      return NextResponse.json({ error: "trashId is required." }, { status: 400 });
    }

    await permanentlyDeleteTrashItem(trashId, {
      userId: session.userId,
      email: session.email,
      fullName: session.fullName,
      role: session.role,
    });

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to permanently delete item";
    if (message.startsWith("TRASH_NOT_FOUND:")) {
      return NextResponse.json({ error: message.replace("TRASH_NOT_FOUND:", "").trim() }, { status: 404 });
    }
    if (message.startsWith("FORBIDDEN:")) {
      return NextResponse.json({ error: message.replace("FORBIDDEN:", "").trim() }, { status: 403 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

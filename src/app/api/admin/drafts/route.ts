import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  saveAdminDraft,
  getAdminDraft,
  listAdminDrafts,
  discardAdminDraft,
  RecoverableDraftEntityType,
} from "@/lib/server/admin-recovery";

export async function GET(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const entityType = searchParams.get("entityType") as RecoverableDraftEntityType | null;
    const entityId = searchParams.get("entityId");

    if (entityType && entityId) {
      const draft = await getAdminDraft(entityType, entityId);
      return NextResponse.json({ draft });
    }

    const drafts = await listAdminDrafts(entityType || undefined);
    return NextResponse.json({ drafts });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load drafts";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const entityType = String(body.entityType || "") as RecoverableDraftEntityType;
    const entityId = String(body.entityId || "").trim();
    const title = String(body.title || "").trim() || `${entityType} draft`;

    if (!entityType || !entityId || body.payload === undefined) {
      return NextResponse.json(
        { error: "entityType, entityId, and payload are required." },
        { status: 400 }
      );
    }

    const draft = await saveAdminDraft({
      entityType,
      entityId,
      title,
      payload: body.payload,
      baseVersion: typeof body.baseVersion === "string" ? body.baseVersion : undefined,
      staff: {
        userId: session.userId,
        email: session.email,
        fullName: session.fullName,
      },
    });

    return NextResponse.json({ success: true, draft });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save draft";
    const status = message.includes("does not support") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const entityType = searchParams.get("entityType") as RecoverableDraftEntityType | null;
    const entityId = searchParams.get("entityId");

    if (!entityType || !entityId) {
      return NextResponse.json(
        { error: "entityType and entityId are required." },
        { status: 400 }
      );
    }

    const discarded = await discardAdminDraft(entityType, entityId, {
      userId: session.userId,
      email: session.email,
      fullName: session.fullName,
    });

    return NextResponse.json({ success: true, discarded });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to discard draft";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

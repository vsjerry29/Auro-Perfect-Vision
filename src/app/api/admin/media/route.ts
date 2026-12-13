import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  getEffectiveMediaAssets,
  saveEffectiveMediaAsset,
  deleteEffectiveMediaAsset,
  logEffectiveAuditEvent,
} from "@/lib/server/cms";
import { moveRecordToTrash } from "@/lib/server/admin-recovery";

export async function GET() {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const assets = await getEffectiveMediaAssets();
    return NextResponse.json({ assets });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load media assets" },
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
    const { fileName, originalName, publicUrl, fileSizeBytes, mimeType, altText } = body;

    if (!publicUrl) {
      return NextResponse.json({ error: "Public URL is required" }, { status: 400 });
    }

    const saved = await saveEffectiveMediaAsset({
      fileName: fileName || "image.webp",
      originalName: originalName || "image.webp",
      publicUrl,
      fileSizeBytes: fileSizeBytes || 100000,
      mimeType: mimeType || "image/webp",
      altText: altText || "Auro Perfect Vision Media Asset",
      uploadedByStaffId: session.userId,
      uploadedByStaffName: session.fullName,
    });

    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: "MEDIA_ASSET_RECORDED",
      entityType: "MediaAsset",
      entityId: saved.id,
      details: { url: saved.publicUrl },
    });

    return NextResponse.json({ success: true, asset: saved });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to record media asset" },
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
      return NextResponse.json({ error: "Media ID required" }, { status: 400 });
    }

    const assets = await getEffectiveMediaAssets();
    const target = assets.find((a) => a.id === id);
    if (!target) {
      return NextResponse.json({ error: "Media asset not found" }, { status: 404 });
    }

    await moveRecordToTrash({
      entityType: "media_asset",
      entityId: target.id,
      itemName: target.originalName || target.fileName,
      categoryLabel: "CMS Media Asset",
      payload: target,
      dependencies: { publicUrl: target.publicUrl },
      staff: {
        userId: session.userId,
        email: session.email,
        fullName: session.fullName,
      },
    });

    await deleteEffectiveMediaAsset(id);
    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: "MEDIA_ASSET_DELETED",
      entityType: "MediaAsset",
      entityId: id,
    });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to delete media asset" },
      { status: 500 }
    );
  }
}

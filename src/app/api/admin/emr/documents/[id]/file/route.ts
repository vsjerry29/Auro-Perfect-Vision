import { readFile } from "fs/promises";
import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  getClinicalDocumentById,
  logClinicalAuditEvent,
  softDeleteClinicalDocument,
} from "@/lib/server/emr";
import {
  authorizeClinicalPatientAccess,
  resolveSafeClinicalFilePath,
} from "@/lib/server/clinical-files";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await getCurrentStaffSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const doc = await getClinicalDocumentById(id);
  if (!doc || !doc.storedFileName) {
    return NextResponse.json({ error: "Clinical document not found." }, { status: 404 });
  }

  const authCheck = await authorizeClinicalPatientAccess(session, doc.patientId);
  if (!authCheck.authorized) {
    return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
  }

  try {
    const filePath = resolveSafeClinicalFilePath(doc.storedFileName);
    const buffer = await readFile(filePath);
    const url = new URL(request.url);
    const download = url.searchParams.get("download") === "1";
    const safeName = (doc.originalFileName || doc.fileName || "clinical-document").replace(/[^a-zA-Z0-9._-]/g, "_");

    logClinicalAuditEvent({
      patientId: doc.patientId,
      staffId: session.userId,
      staffName: session.fullName,
      action: "VIEWED_CLINICAL_DOCUMENT",
      details: { documentId: doc.id, title: doc.title, download },
    });

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": doc.mimeType || "application/octet-stream",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  } catch {
    return NextResponse.json({ error: "Stored clinical file could not be retrieved." }, { status: 404 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await getCurrentStaffSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const doc = await getClinicalDocumentById(id);
  if (!doc) {
    return NextResponse.json({ error: "Clinical document not found." }, { status: 404 });
  }

  const authCheck = await authorizeClinicalPatientAccess(session, doc.patientId);
  if (!authCheck.authorized) {
    return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
  }

  // Only admin, super_admin, or original uploader (assigned therapist) may remove an attachment
  const canDelete =
    session.role === "admin" ||
    session.role === "super_admin" ||
    doc.uploadedBy === session.userId;

  if (!canDelete) {
    return NextResponse.json(
      { error: "Forbidden: Insufficient permissions to remove this clinical attachment." },
      { status: 403 }
    );
  }

  const deleted = await softDeleteClinicalDocument(id, {
    userId: session.userId,
    fullName: session.fullName,
  });

  if (!deleted) {
    return NextResponse.json({ error: "Failed to remove clinical attachment." }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}

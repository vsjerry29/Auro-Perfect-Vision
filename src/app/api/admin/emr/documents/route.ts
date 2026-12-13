import crypto from "crypto";
import path from "path";
import { mkdir, writeFile } from "fs/promises";
import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import { getPrivateDocumentsDir } from "@/lib/server/storage-engine";
import {
  getDocumentsByPatientId,
  getPatientChart,
  saveClinicalDocument,
} from "@/lib/server/emr";
import {
  authorizeClinicalPatientAccess,
  resolveSafeClinicalFilePath,
  validateClinicalFileSignature,
} from "@/lib/server/clinical-files";
import type { ClinicalDocument, ClinicalDocumentType } from "@/lib/types/emr";

const ALLOWED_DOC_TYPES = new Set<ClinicalDocumentType>([
  "eye_examination_image",
  "oct_fundus_scan",
  "external_prescription",
  "clinical_report",
  "visual_field_chart",
  "referral_letter",
  "discharge_summary",
  "intake_form",
]);

export async function GET(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const patientId = (url.searchParams.get("patientId") || "").trim();
  if (!patientId) {
    return NextResponse.json({ error: "patientId is required." }, { status: 400 });
  }

  const authCheck = await authorizeClinicalPatientAccess(session, patientId);
  if (!authCheck.authorized) {
    return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
  }

  try {
    const documents = await getDocumentsByPatientId(patientId);
    return NextResponse.json({ documents });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load clinical documents";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const formData = await request.formData();
    const patientId = String(formData.get("patientId") || "").trim();
    const title = String(formData.get("title") || "").trim();
    const rawType = String(formData.get("documentType") || "eye_examination_image").trim() as ClinicalDocumentType;
    const encounterId = String(formData.get("encounterId") || "").trim() || undefined;
    const assessmentId = String(formData.get("assessmentId") || "").trim() || undefined;
    const notes = String(formData.get("notes") || "").trim() || undefined;
    const file = formData.get("file");

    if (!patientId) {
      return NextResponse.json({ error: "patientId is required." }, { status: 400 });
    }
    if (!title) {
      return NextResponse.json({ error: "Document title / description is required." }, { status: 400 });
    }
    if (!ALLOWED_DOC_TYPES.has(rawType)) {
      return NextResponse.json({ error: "Invalid clinical document category." }, { status: 400 });
    }
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "A valid file upload is required." }, { status: 400 });
    }

    const authCheck = await authorizeClinicalPatientAccess(session, patientId);
    if (!authCheck.authorized) {
      return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
    }

    // Validate encounter/assessment belongs to this patient if supplied
    if (encounterId || assessmentId) {
      const chart = await getPatientChart(patientId);
      if (encounterId && !chart.encounters.some((e) => e.id === encounterId)) {
        return NextResponse.json({ error: "Selected encounter does not belong to this patient." }, { status: 400 });
      }
      if (assessmentId && !chart.assessments.some((a) => a.id === assessmentId)) {
        return NextResponse.json({ error: "Selected assessment does not belong to this patient." }, { status: 400 });
      }
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const sigCheck = validateClinicalFileSignature(buffer, file.type);
    if (!sigCheck.valid || !sigCheck.ext) {
      return NextResponse.json({ error: sigCheck.reason || "Invalid file." }, { status: 400 });
    }

    const docId = `doc-${crypto.randomUUID().slice(0, 12)}`;
    const storedFileName = `${docId}-${crypto.randomBytes(6).toString("hex")}${sigCheck.ext}`;
    const privateDir = path.resolve(getPrivateDocumentsDir());
    await mkdir(privateDir, { recursive: true });
    const destinationPath = resolveSafeClinicalFilePath(storedFileName);
    await writeFile(destinationPath, buffer);

    const originalFileName = path.basename(file.name || `upload${sigCheck.ext}`);
    const document: ClinicalDocument = {
      id: docId,
      patientId,
      encounterId,
      assessmentId,
      title,
      documentType: rawType,
      fileUrl: `/api/admin/emr/documents/${docId}/file`,
      fileName: originalFileName,
      originalFileName,
      storedFileName,
      mimeType: file.type,
      fileSize: buffer.length,
      notes,
      uploadedBy: session.userId,
      uploadedByName: session.fullName,
      uploadedAt: new Date().toISOString(),
    };

    const saved = await saveClinicalDocument(document);
    return NextResponse.json({ success: true, document: saved }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to upload clinical document";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

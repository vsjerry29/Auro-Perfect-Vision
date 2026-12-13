import path from "path";
import { getPrivateDocumentsDir } from "./storage-engine";
import { getPatientChart } from "./emr";
import type { SessionPayload } from "./auth";

export const MAX_CLINICAL_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_CLINICAL_MIME_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};

export function validateClinicalFileSignature(
  buffer: Buffer,
  declaredMimeType: string
): { valid: boolean; ext?: string; reason?: string } {
  const mime = (declaredMimeType || "").toLowerCase().trim();
  const ext = ALLOWED_CLINICAL_MIME_EXT[mime];
  if (!ext) {
    return {
      valid: false,
      reason: "Unsupported file format. Only JPEG, PNG, WebP images and PDF documents are permitted.",
    };
  }

  if (!buffer || buffer.length === 0) {
    return { valid: false, reason: "Uploaded file is empty." };
  }

  if (buffer.length > MAX_CLINICAL_FILE_BYTES) {
    return { valid: false, reason: "File exceeds the 10 MB maximum limit." };
  }

  if (mime === "image/jpeg") {
    if (buffer.length < 3 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
      return { valid: false, reason: "Invalid JPEG file signature." };
    }
    return { valid: true, ext };
  }

  if (mime === "image/png") {
    const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (buffer.length < 8 || !pngSig.every((b, idx) => buffer[idx] === b)) {
      return { valid: false, reason: "Invalid PNG file signature." };
    }
    return { valid: true, ext };
  }

  if (mime === "image/webp") {
    if (
      buffer.length < 12 ||
      buffer.toString("ascii", 0, 4) !== "RIFF" ||
      buffer.toString("ascii", 8, 12) !== "WEBP"
    ) {
      return { valid: false, reason: "Invalid WebP file signature." };
    }
    return { valid: true, ext };
  }

  if (mime === "application/pdf") {
    if (buffer.length < 4 || buffer.toString("ascii", 0, 4) !== "%PDF") {
      return { valid: false, reason: "Invalid PDF file signature." };
    }
    return { valid: true, ext };
  }

  return { valid: false, reason: "Unsupported file format." };
}

export function resolveSafeClinicalFilePath(storedFileName: string): string {
  const baseDir = path.resolve(getPrivateDocumentsDir());
  const safeName = path.basename(storedFileName);
  if (!safeName || safeName !== storedFileName || safeName.includes("..")) {
    throw new Error("Invalid clinical file path.");
  }
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error("Path traversal blocked.");
  }
  return resolved;
}

export async function authorizeClinicalPatientAccess(
  session: SessionPayload,
  patientId: string
): Promise<{ authorized: boolean; status: number; error?: string }> {
  const chart = await getPatientChart(patientId);
  if (!chart.patient) {
    return { authorized: false, status: 404, error: "Patient record not found." };
  }

  if (session.role === "admin" || session.role === "super_admin") {
    return { authorized: true, status: 200 };
  }

  if (session.role === "therapist") {
    const isAssigned =
      Boolean(session.therapistId) &&
      (chart.patient.primaryTherapistId === session.therapistId ||
        chart.encounters.some((e) => e.therapistId === session.therapistId));
    if (!isAssigned) {
      return {
        authorized: false,
        status: 403,
        error: "Forbidden: You are not authorized to access this patient's clinical records.",
      };
    }
    return { authorized: true, status: 200 };
  }

  return { authorized: false, status: 403, error: "Forbidden" };
}

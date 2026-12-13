import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  getWhatsAppStatusAndLogs,
  retryWhatsAppNotification,
} from "@/lib/server/whatsapp";

export async function GET() {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const status = await getWhatsAppStatusAndLogs();
    return NextResponse.json(status);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load WhatsApp status";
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
    const jobId = typeof body.jobId === "string" ? body.jobId.trim() : "";
    if (!jobId) {
      return NextResponse.json({ error: "jobId is required." }, { status: 400 });
    }
    const result = await retryWhatsAppNotification(jobId);
    return NextResponse.json({ success: result.success, result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to retry WhatsApp notification";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

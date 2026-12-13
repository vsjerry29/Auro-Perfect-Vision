import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  getEffectiveIntakeTemplateForOffering,
  saveEffectiveIntakeTemplate,
} from "@/lib/server/cms";

export async function GET(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const offeringId = searchParams.get("offeringId") || "off-1";
    const template = await getEffectiveIntakeTemplateForOffering(offeringId);
    return NextResponse.json({ template });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load intake template" },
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
    const { offeringId, fields } = body;
    if (!offeringId || !Array.isArray(fields)) {
      return NextResponse.json(
        { error: "Offering ID and fields array required" },
        { status: 400 }
      );
    }

    const updated = await saveEffectiveIntakeTemplate(offeringId, fields);
    return NextResponse.json({ success: true, template: updated });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Server error saving intake template" },
      { status: 500 }
    );
  }
}

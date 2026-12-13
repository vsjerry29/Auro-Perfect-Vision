import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  getEffectiveSiteContent,
  saveEffectiveSiteContent,
  getEffectiveCmsRevisions,
  createEffectiveCmsRevision,
  rollbackEffectiveCmsRevision,
  logEffectiveAuditEvent,
} from "@/lib/server/cms";

function revalidateAllPublicPages() {
  try {
    revalidatePath("/", "page");
    revalidatePath("/about", "page");
    revalidatePath("/contact", "page");
    revalidatePath("/therapies", "page");
    revalidatePath("/book", "page");
    revalidatePath("/team", "page");
    revalidatePath("/blogs", "page");
  } catch {
    // Non-Next request context (e.g. unit tests)
  }
}

export async function GET(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const includeRevisions = searchParams.get("revisions") === "true";

    const content = await getEffectiveSiteContent(true);
    const revisions = includeRevisions
      ? await getEffectiveCmsRevisions("global_settings")
      : [];

    return NextResponse.json({ content, revisions });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load CMS content from database" },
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

    if (body.action === "rollback" && body.revisionId) {
      const rolledBack = await rollbackEffectiveCmsRevision(body.revisionId);
      if (!rolledBack) {
        return NextResponse.json({ error: "Revision not found" }, { status: 404 });
      }
      await logEffectiveAuditEvent({
        staffId: session.userId,
        staffEmail: session.email,
        staffName: session.fullName,
        action: "CMS_ROLLBACK",
        entityType: "SiteContent",
        entityId: body.revisionId,
      });
      revalidateAllPublicPages();
      return NextResponse.json({
        success: true,
        content: await getEffectiveSiteContent(true),
      });
    }

    const previous = await getEffectiveSiteContent(true);
    const saved = await saveEffectiveSiteContent(body, body.expectedUpdatedAt);

    await createEffectiveCmsRevision(
      "global_settings",
      `Revision by ${session.fullName}`,
      previous,
      { id: session.userId, fullName: session.fullName }
    );

    revalidateAllPublicPages();

    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: "CMS_UPDATED",
      entityType: "SiteContent",
      entityId: "global_settings",
    });

    return NextResponse.json({ success: true, content: saved });
  } catch (err: any) {
    const isConflict =
      typeof err?.message === "string" && err.message.includes("CMS_CONFLICT");
    return NextResponse.json(
      { error: err.message || "Server error saving site content" },
      { status: isConflict ? 409 : 500 }
    );
  }
}

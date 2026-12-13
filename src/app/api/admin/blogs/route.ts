import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentStaffSession } from "@/lib/server/auth";
import {
  getEffectiveBlogPosts,
  saveEffectiveBlogPost,
  logEffectiveAuditEvent,
} from "@/lib/server/cms";

export async function GET() {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const blogs = await getEffectiveBlogPosts(true);
    return NextResponse.json({ blogs });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to load blog posts" },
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
    if (!body.title) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    const saved = await saveEffectiveBlogPost(body);
    await logEffectiveAuditEvent({
      staffId: session.userId,
      staffEmail: session.email,
      staffName: session.fullName,
      action: body.id ? "BLOG_UPDATED" : "BLOG_CREATED",
      entityType: "BlogPost",
      entityId: saved.id,
      details: { title: saved.title },
    });
    try {
      revalidatePath("/", "page");
      revalidatePath("/blogs", "page");
      revalidatePath(`/blogs/${saved.slug}`, "page");
    } catch {}
    return NextResponse.json({ success: true, post: saved });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Server error saving article" },
      { status: 500 }
    );
  }
}

import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import { getSafeActivityHistory } from "@/lib/server/admin-recovery";

export async function GET(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") || "";
    const actionFilter = searchParams.get("action") || "ALL";
    const limit = Number(searchParams.get("limit") || 100);

    const logs = await getSafeActivityHistory({ search, actionFilter, limit });
    return NextResponse.json({ logs });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load activity history";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

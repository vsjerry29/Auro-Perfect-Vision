import { NextResponse } from "next/server";
import crypto from "crypto";
import { getCurrentStaffSession } from "@/lib/server/auth";
import { isMySQLConfigured, execute, query, withTransaction } from "@/lib/server/mysql";
import { initMySQLSchema } from "@/lib/server/mysql-schema";
import { getEffectiveOfferings, getAllOfferings, saveEffectiveOffering } from "@/lib/server/cms";
import type { ServiceCategory } from "@/lib/types";

const globalCategories = globalThis as typeof globalThis & {
  __apvServiceCategories?: ServiceCategory[];
};

function getMemoryCategories(): ServiceCategory[] {
  if (!globalCategories.__apvServiceCategories) {
    globalCategories.__apvServiceCategories = [];
  }
  return globalCategories.__apvServiceCategories;
}

function toSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || `cat-${Date.now()}`;
}

async function listCategories(): Promise<ServiceCategory[]> {
  if (isMySQLConfigured()) {
    await initMySQLSchema();
    const rows = await query<any>(
      "SELECT id, name, slug, sort_order, created_at, updated_at FROM service_categories ORDER BY sort_order ASC, name ASC"
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      sortOrder: Number(r.sort_order) || 0,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : undefined,
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : undefined,
    }));
  }
  return [...getMemoryCategories()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

export async function GET() {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    let categories = await listCategories();
    if (categories.length === 0) {
      const offerings = await getEffectiveOfferings(true);
      const uniqueNames = Array.from(
        new Set(offerings.map((o) => (o.category || "").trim()).filter(Boolean))
      );
      for (let i = 0; i < uniqueNames.length; i++) {
        const name = uniqueNames[i];
        const cat: ServiceCategory = {
          id: `cat-${crypto.randomUUID().slice(0, 8)}`,
          name,
          slug: toSlug(name),
          sortOrder: i,
        };
        if (isMySQLConfigured()) {
          await execute(
            "INSERT IGNORE INTO service_categories (id, name, slug, sort_order) VALUES (?, ?, ?, ?)",
            [cat.id, cat.name, cat.slug, cat.sortOrder]
          );
        } else {
          getMemoryCategories().push(cat);
        }
      }
      if (uniqueNames.length > 0) {
        categories = await listCategories();
      }
    }

    return NextResponse.json({ categories });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load categories";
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
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) {
      return NextResponse.json({ error: "Category name is required." }, { status: 400 });
    }

    const existing = await listCategories();
    if (existing.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      return NextResponse.json({ error: `Category "${name}" already exists.` }, { status: 409 });
    }

    const cat: ServiceCategory = {
      id: `cat-${crypto.randomUUID().slice(0, 8)}`,
      name,
      slug: toSlug(name),
      sortOrder: existing.length,
    };

    if (isMySQLConfigured()) {
      await initMySQLSchema();
      await execute(
        "INSERT INTO service_categories (id, name, slug, sort_order) VALUES (?, ?, ?, ?)",
        [cat.id, cat.name, cat.slug, cat.sortOrder]
      );
    } else {
      getMemoryCategories().push(cat);
    }

    return NextResponse.json({ success: true, category: cat }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create category";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    if (Array.isArray(body.orderedIds)) {
      if (isMySQLConfigured()) {
        await initMySQLSchema();
        for (let i = 0; i < body.orderedIds.length; i++) {
          await execute("UPDATE service_categories SET sort_order = ? WHERE id = ?", [
            i,
            String(body.orderedIds[i]),
          ]);
        }
      } else {
        const mem = getMemoryCategories();
        body.orderedIds.forEach((id: string, idx: number) => {
          const found = mem.find((c) => c.id === id);
          if (found) found.sortOrder = idx;
        });
      }
      return NextResponse.json({ success: true, categories: await listCategories() });
    }

    const id = typeof body.id === "string" ? body.id.trim() : "";
    const newName = typeof body.name === "string" ? body.name.trim() : "";
    if (!id || !newName) {
      return NextResponse.json({ error: "Category id and new name are required." }, { status: 400 });
    }

    const existing = await listCategories();
    const target = existing.find((c) => c.id === id);
    if (!target) {
      return NextResponse.json({ error: "Category not found." }, { status: 404 });
    }
    if (existing.some((c) => c.id !== id && c.name.toLowerCase() === newName.toLowerCase())) {
      return NextResponse.json({ error: `Category "${newName}" already exists.` }, { status: 409 });
    }

    if (isMySQLConfigured()) {
      await initMySQLSchema();
      await withTransaction(async (conn) => {
        await conn.execute("UPDATE service_categories SET name = ?, slug = ? WHERE id = ?", [
          newName,
          toSlug(newName),
          id,
        ]);
        await conn.execute("UPDATE offerings SET category = ? WHERE category = ?", [
          newName,
          target.name,
        ]);
      });
    } else {
      const oldName = target.name;
      target.name = newName;
      target.slug = toSlug(newName);
      const offerings = getAllOfferings(true);
      for (const o of offerings) {
        if ((o.category || "").toLowerCase() === oldName.toLowerCase()) {
          await saveEffectiveOffering({ ...o, category: newName as any });
        }
      }
    }

    return NextResponse.json({ success: true, categories: await listCategories() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update category";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const url = new URL(request.url);
    const id = (url.searchParams.get("id") || "").trim();
    const reassignTo = (url.searchParams.get("reassignTo") || "Uncategorized").trim() || "Uncategorized";
    if (!id) {
      return NextResponse.json({ error: "Category id is required." }, { status: 400 });
    }

    const existing = await listCategories();
    const target = existing.find((c) => c.id === id);
    if (!target) {
      return NextResponse.json({ error: "Category not found." }, { status: 404 });
    }

    let affectedCount = 0;
    if (isMySQLConfigured()) {
      await initMySQLSchema();
      await withTransaction(async (conn) => {
        const [updateResult] = await conn.execute(
          "UPDATE offerings SET category = ? WHERE category = ?",
          [reassignTo, target.name]
        );
        affectedCount = Number((updateResult as any)?.affectedRows || 0);
        await conn.execute("DELETE FROM service_categories WHERE id = ?", [id]);
      });
    } else {
      const offerings = getAllOfferings(true);
      for (const o of offerings) {
        if ((o.category || "").toLowerCase() === target.name.toLowerCase()) {
          await saveEffectiveOffering({ ...o, category: reassignTo as any });
          affectedCount++;
        }
      }
      const mem = getMemoryCategories();
      const idx = mem.findIndex((c) => c.id === id);
      if (idx !== -1) mem.splice(idx, 1);
    }

    return NextResponse.json({
      success: true,
      affectedCount,
      reassignedTo: reassignTo,
      categories: await listCategories(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete category";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

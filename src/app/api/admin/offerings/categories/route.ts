import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import crypto from "crypto";
import { getCurrentStaffSession } from "@/lib/server/auth";
import { isMySQLConfigured, execute, query, withTransaction } from "@/lib/server/mysql";
import { initMySQLSchema } from "@/lib/server/mysql-schema";
import {
  getEffectiveOfferings,
  getAllOfferings,
  saveEffectiveOffering,
  getEffectiveServiceCategories,
  getMemoryServiceCategories,
  ensureUncategorizedCategory,
  isUncategorizedCategory,
  UNCATEGORIZED_CATEGORY_NAME,
} from "@/lib/server/cms";
import type { ServiceCategory } from "@/lib/types";

function revalidatePublicCategoryPages() {
  try {
    revalidatePath("/", "page");
    revalidatePath("/therapies", "page");
    revalidatePath("/book", "page");
  } catch {
    // Non-Next request context (e.g. unit tests)
  }
}

function toSlug(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || `cat-${Date.now()}`
  );
}

async function listCategories(): Promise<ServiceCategory[]> {
  return getEffectiveServiceCategories();
}

export async function GET() {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await ensureUncategorizedCategory();
    let categories = await listCategories();

    // Bootstrap missing categories from existing offerings without creating duplicates
    const offerings = await getEffectiveOfferings(true);
    const existingNames = new Set(categories.map((c) => c.name.trim().toLowerCase()));
    const existingSlugs = new Set(categories.map((c) => c.slug.trim().toLowerCase()));
    const missingNames = Array.from(
      new Set(offerings.map((o) => (o.category || "").trim()).filter(Boolean))
    ).filter((n) => !existingNames.has(n.toLowerCase()) && !existingSlugs.has(toSlug(n).toLowerCase()));

    if (missingNames.length > 0) {
      let nextOrder = categories.length;
      for (const name of missingNames) {
        if (isUncategorizedCategory(name)) continue;
        const cat: ServiceCategory = {
          id: `cat-${crypto.randomUUID().slice(0, 8)}`,
          name,
          slug: toSlug(name),
          sortOrder: nextOrder++,
        };
        if (isMySQLConfigured()) {
          await execute(
            "INSERT IGNORE INTO service_categories (id, name, slug, sort_order) VALUES (?, ?, ?, ?)",
            [cat.id, cat.name, cat.slug, cat.sortOrder]
          );
        } else {
          getMemoryServiceCategories().push(cat);
        }
      }
      categories = await listCategories();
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
    const body = await request.json().catch(() => ({}));
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) {
      return NextResponse.json({ error: "Category name is required." }, { status: 400 });
    }
    if (name.length > 80) {
      return NextResponse.json({ error: "Category name must be 80 characters or fewer." }, { status: 400 });
    }

    const slug = toSlug(name);
    await ensureUncategorizedCategory();
    const existing = await listCategories();

    if (
      isUncategorizedCategory(name) ||
      existing.some(
        (c) => c.name.trim().toLowerCase() === name.toLowerCase() || c.slug.toLowerCase() === slug.toLowerCase()
      )
    ) {
      return NextResponse.json({ error: `Category "${name}" already exists.` }, { status: 409 });
    }

    const maxSort = existing.reduce((max, c) => Math.max(max, c.sortOrder), -1);
    const cat: ServiceCategory = {
      id: `cat-${crypto.randomUUID().slice(0, 8)}`,
      name,
      slug,
      sortOrder: maxSort + 1,
    };

    if (isMySQLConfigured()) {
      await initMySQLSchema();
      await withTransaction(async (conn) => {
        await conn.execute(
          "INSERT INTO service_categories (id, name, slug, sort_order) VALUES (?, ?, ?, ?)",
          [cat.id, cat.name, cat.slug, cat.sortOrder]
        );
      });
    } else {
      getMemoryServiceCategories().push(cat);
    }

    revalidatePublicCategoryPages();
    return NextResponse.json(
      { success: true, category: cat, categories: await listCategories() },
      { status: 201 }
    );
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
    const body = await request.json().catch(() => ({}));
    await ensureUncategorizedCategory();

    // Reorder mode
    if (Array.isArray(body.orderedIds)) {
      const orderedIds: string[] = body.orderedIds
        .map((id: unknown) => (typeof id === "string" ? id.trim() : ""))
        .filter(Boolean);

      if (orderedIds.length === 0) {
        return NextResponse.json({ error: "orderedIds must be a non-empty array." }, { status: 400 });
      }
      if (new Set(orderedIds).size !== orderedIds.length) {
        return NextResponse.json({ error: "Duplicate category IDs in reorder payload." }, { status: 400 });
      }

      const existing = await listCategories();
      const existingIds = new Set(existing.map((c) => c.id));
      const invalidId = orderedIds.find((id) => !existingIds.has(id));
      if (invalidId) {
        return NextResponse.json({ error: `Unknown category id: ${invalidId}` }, { status: 400 });
      }

      // Append any categories not listed in orderedIds preserving their relative order
      const remainingIds = existing.filter((c) => !orderedIds.includes(c.id)).map((c) => c.id);
      const finalOrder = [...orderedIds, ...remainingIds];

      if (isMySQLConfigured()) {
        await initMySQLSchema();
        await withTransaction(async (conn) => {
          for (let i = 0; i < finalOrder.length; i++) {
            await conn.execute("UPDATE service_categories SET sort_order = ? WHERE id = ?", [
              i,
              finalOrder[i],
            ]);
          }
        });
      } else {
        const mem = getMemoryServiceCategories();
        finalOrder.forEach((id, idx) => {
          const found = mem.find((c) => c.id === id);
          if (found) found.sortOrder = idx;
        });
      }

      revalidatePublicCategoryPages();
      return NextResponse.json({ success: true, categories: await listCategories() });
    }

    // Rename mode
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const newName = typeof body.name === "string" ? body.name.trim() : "";
    if (!id || !newName) {
      return NextResponse.json({ error: "Category id and new name are required." }, { status: 400 });
    }
    if (newName.length > 80) {
      return NextResponse.json({ error: "Category name must be 80 characters or fewer." }, { status: 400 });
    }

    const existing = await listCategories();
    const target = existing.find((c) => c.id === id);
    if (!target) {
      return NextResponse.json({ error: "Category not found." }, { status: 404 });
    }
    if (isUncategorizedCategory(target)) {
      return NextResponse.json(
        { error: 'The "Uncategorized" category cannot be renamed.' },
        { status: 400 }
      );
    }
    if (isUncategorizedCategory(newName)) {
      return NextResponse.json(
        { error: 'Cannot rename a category to "Uncategorized".' },
        { status: 409 }
      );
    }

    const newSlug = toSlug(newName);
    if (
      existing.some(
        (c) =>
          c.id !== id &&
          (c.name.trim().toLowerCase() === newName.toLowerCase() || c.slug.toLowerCase() === newSlug.toLowerCase())
      )
    ) {
      return NextResponse.json({ error: `Category "${newName}" already exists.` }, { status: 409 });
    }

    if (isMySQLConfigured()) {
      await initMySQLSchema();
      await withTransaction(async (conn) => {
        await conn.execute("UPDATE service_categories SET name = ?, slug = ? WHERE id = ?", [
          newName,
          newSlug,
          id,
        ]);
        await conn.execute("UPDATE offerings SET category = ? WHERE LOWER(category) = LOWER(?)", [
          newName,
          target.name,
        ]);
      });
    } else {
      const oldName = target.name;
      target.name = newName;
      target.slug = newSlug;
      const offerings = getAllOfferings(true);
      for (const o of offerings) {
        if ((o.category || "").toLowerCase() === oldName.toLowerCase()) {
          await saveEffectiveOffering({ ...o, category: newName });
        }
      }
    }

    revalidatePublicCategoryPages();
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
    const rawReassignTo = (url.searchParams.get("reassignTo") || "").trim();
    const reassignToInput = rawReassignTo || UNCATEGORIZED_CATEGORY_NAME;

    if (!id) {
      return NextResponse.json({ error: "Category id is required." }, { status: 400 });
    }

    await ensureUncategorizedCategory();
    const existing = await listCategories();
    const target = existing.find((c) => c.id === id);
    if (!target) {
      return NextResponse.json({ error: "Category not found." }, { status: 404 });
    }
    if (isUncategorizedCategory(target)) {
      return NextResponse.json(
        { error: 'The "Uncategorized" category cannot be deleted.' },
        { status: 400 }
      );
    }

    // Validate reassignment target on the server
    const reassignTarget = existing.find(
      (c) =>
        c.id === reassignToInput ||
        c.name.trim().toLowerCase() === reassignToInput.toLowerCase() ||
        c.slug.trim().toLowerCase() === reassignToInput.toLowerCase()
    );
    if (!reassignTarget) {
      return NextResponse.json(
        { error: `Invalid reassignment category "${reassignToInput}".` },
        { status: 400 }
      );
    }
    if (reassignTarget.id === target.id) {
      return NextResponse.json(
        { error: "Cannot reassign services to the category being deleted." },
        { status: 400 }
      );
    }

    const canonicalReassignName = reassignTarget.name;
    let affectedCount = 0;

    if (isMySQLConfigured()) {
      await initMySQLSchema();
      await withTransaction(async (conn) => {
        const [updateResult] = await conn.execute(
          "UPDATE offerings SET category = ? WHERE LOWER(category) = LOWER(?)",
          [canonicalReassignName, target.name]
        );
        affectedCount = Number((updateResult as any)?.affectedRows || 0);
        await conn.execute("DELETE FROM service_categories WHERE id = ?", [id]);
      });
    } else {
      const offerings = getAllOfferings(true);
      for (const o of offerings) {
        if ((o.category || "").toLowerCase() === target.name.toLowerCase()) {
          await saveEffectiveOffering({ ...o, category: canonicalReassignName });
          affectedCount++;
        }
      }
      const mem = getMemoryServiceCategories();
      const idx = mem.findIndex((c) => c.id === id);
      if (idx !== -1) mem.splice(idx, 1);
    }

    revalidatePublicCategoryPages();
    return NextResponse.json({
      success: true,
      affectedCount,
      reassignedTo: canonicalReassignName,
      categories: await listCategories(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete category";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

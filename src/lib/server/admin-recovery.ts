import crypto from "crypto";
import { isMySQLConfigured, execute, query } from "./mysql";
import { initMySQLSchema } from "./mysql-schema";
import { isTestMode } from "./storage-engine";
import {
  getAuditLogs,
  getEffectiveOfferings,
  getEffectiveProgrammes,
  getEffectiveTherapists,
  getEffectiveBlogPosts,
  getEffectiveMediaAssets,
  getEffectiveWeeklySchedule,
  getEffectiveLeaveExceptions,
  saveEffectiveOffering,
  saveEffectiveProgramme,
  saveEffectiveTherapist,
  saveEffectiveBlogPost,
  saveEffectiveMediaAsset,
  saveEffectiveWeeklySchedule,
  addEffectiveLeaveException,
  logEffectiveAuditEvent,
} from "./cms";
import * as db from "./mysql-db";
import { validateWeeklySchedule } from "@/lib/utils/schedule-slots";
import type {
  AuditLogEntry,
  BlogPost,
  LeaveException,
  MediaAsset,
  Offering,
  Programme,
  RecurringScheduleDay,
  Therapist,
} from "@/lib/types";

export type RecoverableDraftEntityType =
  | "schedule"
  | "cms_site"
  | "offering"
  | "therapist"
  | "programme"
  | "invoice";

export type RecoverableTrashEntityType =
  | "therapist"
  | "offering"
  | "programme"
  | "blog_post"
  | "media_asset"
  | "schedule_period"
  | "leave_exception";

const ALLOWED_DRAFT_TYPES = new Set<string>([
  "schedule",
  "cms_site",
  "offering",
  "therapist",
  "programme",
  "invoice",
]);

const ALLOWED_TRASH_TYPES = new Set<string>([
  "therapist",
  "offering",
  "programme",
  "blog_post",
  "media_asset",
  "schedule_period",
  "leave_exception",
]);

export interface AdminDraftRecord<T = unknown> {
  id: string;
  entityType: RecoverableDraftEntityType;
  entityId: string;
  title: string;
  payload: T;
  baseVersion?: string;
  savedById: string;
  savedByName: string;
  updatedAt: string;
}

export interface AdminTrashRecord<T = unknown> {
  id: string;
  entityType: RecoverableTrashEntityType;
  entityId: string;
  itemName: string;
  categoryLabel: string;
  payload: T;
  dependencies?: Record<string, unknown>;
  deletedById: string;
  deletedByName: string;
  deletedAt: string;
  expiresAt: string;
  restoredAt?: string | null;
  restoredByName?: string | null;
  permanentlyDeletedAt?: string | null;
}

const globalRecovery = globalThis as typeof globalThis & {
  __apvAdminDrafts?: Map<string, AdminDraftRecord>;
  __apvAdminTrash?: AdminTrashRecord[];
};

function getDraftsMap(): Map<string, AdminDraftRecord> {
  if (!globalRecovery.__apvAdminDrafts) {
    globalRecovery.__apvAdminDrafts = new Map();
  }
  return globalRecovery.__apvAdminDrafts;
}

function getTrashStore(): AdminTrashRecord[] {
  if (!globalRecovery.__apvAdminTrash) {
    globalRecovery.__apvAdminTrash = [];
  }
  return globalRecovery.__apvAdminTrash;
}

function useDb(): boolean {
  return isMySQLConfigured() && !isTestMode();
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. PERSISTENT DRAFTS
// ─────────────────────────────────────────────────────────────────────────────

export async function saveAdminDraft<T>(input: {
  entityType: RecoverableDraftEntityType;
  entityId: string;
  title: string;
  payload: T;
  baseVersion?: string;
  staff: { userId: string; email?: string; fullName: string };
}): Promise<AdminDraftRecord<T>> {
  if (!ALLOWED_DRAFT_TYPES.has(input.entityType)) {
    throw new Error("This record type does not support administrative drafts.");
  }

  const key = `${input.entityType}:${input.entityId}`;
  const now = new Date().toISOString();
  const draft: AdminDraftRecord<T> = {
    id: `draft-${crypto.randomUUID().slice(0, 12)}`,
    entityType: input.entityType,
    entityId: input.entityId,
    title: input.title.trim() || `${input.entityType} draft`,
    payload: input.payload,
    baseVersion: input.baseVersion,
    savedById: input.staff.userId,
    savedByName: input.staff.fullName,
    updatedAt: now,
  };

  if (useDb()) {
    await initMySQLSchema();
    await execute(
      `INSERT INTO admin_drafts (
        id, entity_type, entity_id, title, payload_json, base_version, saved_by_id, saved_by_name, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
      ON DUPLICATE KEY UPDATE
        title = VALUES(title),
        payload_json = VALUES(payload_json),
        base_version = VALUES(base_version),
        saved_by_id = VALUES(saved_by_id),
        saved_by_name = VALUES(saved_by_name),
        updated_at = NOW()`,
      [
        draft.id,
        draft.entityType,
        draft.entityId,
        draft.title,
        JSON.stringify(draft.payload),
        draft.baseVersion || null,
        draft.savedById,
        draft.savedByName,
      ]
    );
  } else {
    getDraftsMap().set(key, draft);
  }

  await logEffectiveAuditEvent({
    staffId: input.staff.userId,
    staffEmail: input.staff.email || "",
    staffName: input.staff.fullName,
    action: "ADMIN_DRAFT_SAVED",
    entityType: input.entityType,
    entityId: input.entityId,
    details: { title: draft.title },
  });

  return draft;
}

export async function getAdminDraft<T = unknown>(
  entityType: RecoverableDraftEntityType,
  entityId: string
): Promise<AdminDraftRecord<T> | null> {
  if (useDb()) {
    await initMySQLSchema();
    const rows = await query<any>(
      "SELECT * FROM admin_drafts WHERE entity_type = ? AND entity_id = ? LIMIT 1",
      [entityType, entityId]
    );
    if (!rows || rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      title: r.title,
      payload: JSON.parse(r.payload_json),
      baseVersion: r.base_version || undefined,
      savedById: r.saved_by_id,
      savedByName: r.saved_by_name,
      updatedAt: r.updated_at,
    };
  }

  return (getDraftsMap().get(`${entityType}:${entityId}`) as AdminDraftRecord<T>) || null;
}

export async function listAdminDrafts(
  entityType?: RecoverableDraftEntityType
): Promise<AdminDraftRecord[]> {
  if (useDb()) {
    await initMySQLSchema();
    const rows = entityType
      ? await query<any>(
          "SELECT * FROM admin_drafts WHERE entity_type = ? ORDER BY updated_at DESC",
          [entityType]
        )
      : await query<any>("SELECT * FROM admin_drafts ORDER BY updated_at DESC");
    return rows.map((r) => ({
      id: r.id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      title: r.title,
      payload: JSON.parse(r.payload_json),
      baseVersion: r.base_version || undefined,
      savedById: r.saved_by_id,
      savedByName: r.saved_by_name,
      updatedAt: r.updated_at,
    }));
  }

  const all = Array.from(getDraftsMap().values());
  return entityType ? all.filter((d) => d.entityType === entityType) : all;
}

export async function discardAdminDraft(
  entityType: RecoverableDraftEntityType,
  entityId: string,
  staff?: { userId: string; email?: string; fullName: string }
): Promise<boolean> {
  let deleted = false;
  if (useDb()) {
    await initMySQLSchema();
    const res = await execute(
      "DELETE FROM admin_drafts WHERE entity_type = ? AND entity_id = ?",
      [entityType, entityId]
    );
    deleted = res.affectedRows > 0;
  } else {
    deleted = getDraftsMap().delete(`${entityType}:${entityId}`);
  }

  if (deleted && staff) {
    await logEffectiveAuditEvent({
      staffId: staff.userId,
      staffEmail: staff.email || "",
      staffName: staff.fullName,
      action: "ADMIN_DRAFT_DISCARDED",
      entityType,
      entityId,
    });
  }
  return deleted;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. RECENTLY DELETED / SOFT-DELETE TRASH (30-DAY RETENTION)
// ─────────────────────────────────────────────────────────────────────────────

export async function moveRecordToTrash<T>(input: {
  entityType: RecoverableTrashEntityType;
  entityId: string;
  itemName: string;
  categoryLabel: string;
  payload: T;
  dependencies?: Record<string, unknown>;
  staff: { userId: string; email?: string; fullName: string };
}): Promise<AdminTrashRecord<T>> {
  if (!ALLOWED_TRASH_TYPES.has(input.entityType)) {
    throw new Error(
      "Clinical, financial, and legal records cannot be moved to ordinary trash; use archive/amendment workflows."
    );
  }

  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const record: AdminTrashRecord<T> = {
    id: `trash-${crypto.randomUUID().slice(0, 12)}`,
    entityType: input.entityType,
    entityId: input.entityId,
    itemName: input.itemName,
    categoryLabel: input.categoryLabel,
    payload: input.payload,
    dependencies: input.dependencies || {},
    deletedById: input.staff.userId,
    deletedByName: input.staff.fullName,
    deletedAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    restoredAt: null,
    restoredByName: null,
    permanentlyDeletedAt: null,
  };

  if (useDb()) {
    await initMySQLSchema();
    await execute(
      `INSERT INTO admin_trash (
        id, entity_type, entity_id, item_name, category_label, payload_json,
        dependencies_json, deleted_by_id, deleted_by_name, deleted_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL 30 DAY))`,
      [
        record.id,
        record.entityType,
        record.entityId,
        record.itemName,
        record.categoryLabel,
        JSON.stringify(record.payload),
        JSON.stringify(record.dependencies || {}),
        record.deletedById,
        record.deletedByName,
      ]
    );
  } else {
    getTrashStore().unshift(record);
  }

  await logEffectiveAuditEvent({
    staffId: input.staff.userId,
    staffEmail: input.staff.email || "",
    staffName: input.staff.fullName,
    action: "MOVED_TO_RECENTLY_DELETED",
    entityType: input.entityType,
    entityId: input.entityId,
    details: { itemName: input.itemName, trashId: record.id, retentionDays: 30 },
  });

  return record;
}

export async function listTrashItems(): Promise<AdminTrashRecord[]> {
  if (useDb()) {
    await initMySQLSchema();
    const rows = await query<any>(
      `SELECT * FROM admin_trash
       WHERE restored_at IS NULL AND permanently_deleted_at IS NULL AND expires_at > NOW()
       ORDER BY deleted_at DESC`
    );
    return rows.map((r) => ({
      id: r.id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      itemName: r.item_name,
      categoryLabel: r.category_label,
      payload: JSON.parse(r.payload_json),
      dependencies:
        typeof r.dependencies_json === "string"
          ? JSON.parse(r.dependencies_json)
          : r.dependencies_json || {},
      deletedById: r.deleted_by_id,
      deletedByName: r.deleted_by_name,
      deletedAt: r.deleted_at,
      expiresAt: r.expires_at,
      restoredAt: r.restored_at,
      restoredByName: r.restored_by_name,
      permanentlyDeletedAt: r.permanently_deleted_at,
    }));
  }

  const nowMs = Date.now();
  return getTrashStore().filter(
    (item) =>
      !item.restoredAt &&
      !item.permanentlyDeletedAt &&
      new Date(item.expiresAt).getTime() > nowMs
  );
}

export async function restoreTrashItem(
  trashId: string,
  staff: { userId: string; email?: string; fullName: string }
): Promise<{ success: boolean; restoredItem: AdminTrashRecord }> {
  const items = await listTrashItems();
  const target = items.find((i) => i.id === trashId);
  if (!target) {
    throw new Error("TRASH_NOT_FOUND: Item not found or retention period has expired.");
  }

  // Restore by entity type with duplicate / conflict validation
  if (target.entityType === "offering") {
    const offering = target.payload as Offering;
    const existing = await getEffectiveOfferings(true);
    if (existing.some((o) => o.id === offering.id || o.slug === offering.slug)) {
      throw new Error(
        `RESTORE_CONFLICT: A service with ID "${offering.id}" or slug "${offering.slug}" already exists.`
      );
    }
    await saveEffectiveOffering(offering);
  } else if (target.entityType === "programme") {
    const prog = target.payload as Programme;
    const existing = await getEffectiveProgrammes(true);
    if (existing.some((p) => p.id === prog.id || p.slug === prog.slug)) {
      throw new Error(
        `RESTORE_CONFLICT: A programme with ID "${prog.id}" or slug "${prog.slug}" already exists.`
      );
    }
    await saveEffectiveProgramme(prog);
  } else if (target.entityType === "therapist") {
    const therapist = target.payload as Therapist;
    const existing = await getEffectiveTherapists(true);
    const conflict = existing.find((t) => t.id === therapist.id && !t.isArchived);
    if (conflict) {
      throw new Error(`RESTORE_CONFLICT: Practitioner "${therapist.displayName}" is already active.`);
    }
    await saveEffectiveTherapist({ ...therapist, isArchived: false });
  } else if (target.entityType === "blog_post") {
    const post = target.payload as BlogPost;
    const existing = await getEffectiveBlogPosts(true);
    if (existing.some((b) => b.id === post.id || b.slug === post.slug)) {
      throw new Error(`RESTORE_CONFLICT: A blog post with slug "${post.slug}" already exists.`);
    }
    await saveEffectiveBlogPost(post);
  } else if (target.entityType === "media_asset") {
    const asset = target.payload as MediaAsset;
    const existing = await getEffectiveMediaAssets();
    if (existing.some((m) => m.id === asset.id)) {
      throw new Error("RESTORE_CONFLICT: This media asset already exists in the library.");
    }
    await saveEffectiveMediaAsset(asset);
  } else if (target.entityType === "leave_exception") {
    const leave = target.payload as LeaveException;
    const existing = await getEffectiveLeaveExceptions();
    if (
      existing.some(
        (l) => l.date === leave.date && l.therapistId === leave.therapistId
      )
    ) {
      throw new Error(`RESTORE_CONFLICT: An exception for ${leave.date} already exists.`);
    }
    await addEffectiveLeaveException(leave.date, leave.reason, leave.therapistId);
  } else if (target.entityType === "schedule_period") {
    const snap = target.payload as {
      therapistId: string;
      dayOfWeek: number;
      period: { id: string; startTime: string; endTime: string };
    };
    const currentSchedule = await getEffectiveWeeklySchedule(snap.therapistId);
    const updatedSchedule: RecurringScheduleDay[] = currentSchedule.map((day) => {
      if (day.dayOfWeek !== snap.dayOfWeek) return day;
      return {
        ...day,
        active: true,
        slots: [...day.slots, snap.period],
      };
    });
    const validated = validateWeeklySchedule(updatedSchedule);
    await saveEffectiveWeeklySchedule(validated, snap.therapistId);
  }

  const nowIso = new Date().toISOString();
  if (useDb()) {
    await initMySQLSchema();
    await execute(
      "UPDATE admin_trash SET restored_at = NOW(), restored_by_name = ? WHERE id = ?",
      [staff.fullName, trashId]
    );
  } else {
    target.restoredAt = nowIso;
    target.restoredByName = staff.fullName;
  }

  await logEffectiveAuditEvent({
    staffId: staff.userId,
    staffEmail: staff.email || "",
    staffName: staff.fullName,
    action: "TRASH_ITEM_RESTORED",
    entityType: target.entityType,
    entityId: target.entityId,
    details: { itemName: target.itemName, trashId: target.id },
  });

  return { success: true, restoredItem: target };
}

export async function permanentlyDeleteTrashItem(
  trashId: string,
  staff: { userId: string; email?: string; fullName: string; role: string }
): Promise<boolean> {
  if (staff.role !== "super_admin") {
    throw new Error("FORBIDDEN: Only Super Administrators can permanently purge deleted records.");
  }

  const items = await listTrashItems();
  const target = items.find((i) => i.id === trashId);
  if (!target) {
    throw new Error("TRASH_NOT_FOUND: Item not found.");
  }

  if (useDb()) {
    await initMySQLSchema();
    await execute("UPDATE admin_trash SET permanently_deleted_at = NOW() WHERE id = ?", [trashId]);
  } else {
    target.permanentlyDeletedAt = new Date().toISOString();
  }

  await logEffectiveAuditEvent({
    staffId: staff.userId,
    staffEmail: staff.email || "",
    staffName: staff.fullName,
    action: "TRASH_ITEM_PERMANENTLY_DELETED",
    entityType: target.entityType,
    entityId: target.entityId,
    details: { itemName: target.itemName, trashId },
  });

  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. SAFE ADMIN ACTIVITY HISTORY
// ─────────────────────────────────────────────────────────────────────────────

const REDACTED_KEYS = new Set([
  "password",
  "passwordHash",
  "salt",
  "token",
  "invitationToken",
  "secret",
  "apiKey",
  "medicalHistory",
  "intakeAnswers",
  "subjective",
  "objective",
]);

function sanitizeAuditDetails(details?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!details || typeof details !== "object") return undefined;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    if (REDACTED_KEYS.has(k)) continue;
    clean[k] = v;
  }
  return clean;
}

export async function getSafeActivityHistory(options?: {
  search?: string;
  actionFilter?: string;
  limit?: number;
}): Promise<AuditLogEntry[]> {
  const limit = Math.min(200, Math.max(10, options?.limit || 100));
  const rawLogs = useDb() ? await db.dbGetAuditLogs(limit) : getAuditLogs();

  const searchLower = (options?.search || "").trim().toLowerCase();
  const actionFilter = (options?.actionFilter || "").trim().toUpperCase();

  return rawLogs
    .map((entry) => ({
      ...entry,
      details: sanitizeAuditDetails(entry.details),
    }))
    .filter((entry) => {
      if (actionFilter && actionFilter !== "ALL" && !entry.action.toUpperCase().includes(actionFilter)) {
        return false;
      }
      if (!searchLower) return true;
      const haystack = `${entry.staffName} ${entry.staffEmail} ${entry.action} ${entry.entityType} ${entry.entityId} ${JSON.stringify(entry.details || {})}`.toLowerCase();
      return haystack.includes(searchLower);
    })
    .slice(0, limit);
}

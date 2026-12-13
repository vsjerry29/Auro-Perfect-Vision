"use client";

import React, { useEffect, useState } from "react";
import {
  Trash2,
  RotateCcw,
  ShieldAlert,
  AlertCircle,
  CheckCircle2,
  Clock,
} from "lucide-react";

interface TrashItem {
  id: string;
  entityType: string;
  entityId: string;
  itemName: string;
  categoryLabel: string;
  dependencies?: Record<string, unknown>;
  deletedByName: string;
  deletedAt: string;
  expiresAt: string;
}

export default function AdminTrashPage() {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const fetchTrash = async () => {
    setLoading(true);
    setErrorMsg(null);
    setForbidden(false);
    try {
      const res = await fetch("/api/admin/trash");
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load Recently Deleted items");
      setItems(data.items || []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load Recently Deleted items");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTrash();
  }, []);

  const handleRestore = async (item: TrashItem) => {
    setBusyId(item.id);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/trash", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trashId: item.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to restore item");
        return;
      }
      showToast(`Restored "${item.itemName}" with original ID and relationships.`);
      await fetchTrash();
    } catch {
      setErrorMsg("Network error restoring item.");
    } finally {
      setBusyId(null);
    }
  };

  const handlePermanentDelete = async (item: TrashItem) => {
    if (
      !confirm(
        `Permanently delete "${item.itemName}"? This cannot be undone and will be recorded in the audit log.`
      )
    ) {
      return;
    }
    setBusyId(item.id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/trash?trashId=${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to permanently delete item");
        return;
      }
      showToast(`Permanently deleted "${item.itemName}".`);
      await fetchTrash();
    } catch {
      setErrorMsg("Network error permanently deleting item.");
    } finally {
      setBusyId(null);
    }
  };

  if (forbidden) {
    return (
      <div className="bg-white rounded-3xl border border-rose-200 p-10 text-center max-w-xl mx-auto mt-10 space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
        <h2 className="text-xl font-bold text-ink">Super Admin Access Required</h2>
        <p className="text-xs text-ink-muted">
          Recently Deleted recovery and permanent purge controls are restricted to Super Administrators.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 bg-brand-purple text-white px-5 py-3 rounded-2xl shadow-lg text-xs flex items-center gap-2 border border-brand-orange/40">
          <CheckCircle2 className="w-4 h-4 text-brand-orange" />
          <span>{toast}</span>
        </div>
      )}

      <div className="border-b border-brand-gray pb-4">
        <h2 className="text-2xl font-bold text-ink">Recently Deleted (30-Day Recovery)</h2>
        <p className="text-xs text-ink-muted mt-1">
          Recoverable administrative records (therapists, services, programmes, media, schedule periods, and leave exceptions). Patient EMR records, invoices, and financial ledgers are permanently retained and excluded from ordinary trash.
        </p>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="bg-surface-card rounded-2xl border border-brand-gray shadow-soft overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-xs text-ink-muted">Loading Recently Deleted...</div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center text-xs text-ink-muted space-y-2">
            <Trash2 className="w-8 h-8 mx-auto text-ink-muted/50" />
            <p>No recoverable deleted items in the 30-day retention window.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-surface-warm border-b border-brand-gray text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
                  <th className="p-4">Item Name</th>
                  <th className="p-4">Category</th>
                  <th className="p-4">Deleted By</th>
                  <th className="p-4">Deleted At</th>
                  <th className="p-4">Retention</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-gray">
                {items.map((item) => {
                  const daysLeft = Math.max(
                    0,
                    Math.ceil(
                      (new Date(item.expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000)
                    )
                  );
                  return (
                    <tr key={item.id} className="hover:bg-surface-warm/40">
                      <td className="p-4">
                        <div className="font-bold text-ink">{item.itemName}</div>
                        <div className="text-[11px] font-mono text-ink-muted">ID: {item.entityId}</div>
                      </td>
                      <td className="p-4">
                        <span className="px-2.5 py-0.5 rounded-full bg-brand-lavender/50 text-brand-purple font-semibold text-[11px]">
                          {item.categoryLabel}
                        </span>
                      </td>
                      <td className="p-4 text-ink">{item.deletedByName}</td>
                      <td className="p-4 text-ink-muted font-mono text-[11px]">
                        {new Date(item.deletedAt).toLocaleString()}
                      </td>
                      <td className="p-4 text-ink-muted">
                        <span className="inline-flex items-center gap-1 text-[11px]">
                          <Clock className="w-3 h-3 text-brand-orange" />
                          <span>{daysLeft} day(s) left</span>
                        </span>
                      </td>
                      <td className="p-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleRestore(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-brand-purple text-white text-[11px] font-semibold hover:bg-brand-violet disabled:opacity-50"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Restore</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handlePermanentDelete(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-semibold hover:bg-rose-100 disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Purge</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

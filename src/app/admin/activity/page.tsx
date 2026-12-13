"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import type { AuditLogEntry } from "@/lib/types";
import { History, Search, AlertCircle } from "lucide-react";

export default function AdminActivityPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadLogs = async (q = search, act = actionFilter) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("search", q.trim());
      if (act && act !== "ALL") params.set("action", act);
      const res = await fetch(`/api/admin/activity?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load activity history");
      setLogs(data.logs || []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load activity history");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs("", "ALL");
  }, []);

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadLogs(search, actionFilter);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div className="border-b border-brand-gray pb-4">
        <h2 className="text-2xl font-bold text-ink">Admin Activity History</h2>
        <p className="text-xs text-ink-muted mt-1">
          Searchable operational log of CMS, schedule, booking, invoice, and recovery actions (confidential clinical/credential fields excluded).
        </p>
      </div>

      <form
        onSubmit={handleFilterSubmit}
        className="bg-white p-4 rounded-2xl border border-brand-gray flex flex-col sm:flex-row gap-3 text-xs"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by staff name, action, record ID..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-brand-gray"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            loadLogs(search, e.target.value);
          }}
          className="px-3 py-2 rounded-xl border border-brand-gray bg-surface-warm font-semibold"
        >
          <option value="ALL">All Actions</option>
          <option value="SCHEDULE">Schedules &amp; Leave</option>
          <option value="TRASH">Recently Deleted &amp; Restores</option>
          <option value="DRAFT">Drafts</option>
          <option value="INVOICE">Invoices &amp; Billing</option>
          <option value="CMS">Website CMS</option>
          <option value="THERAPIST">Practitioners</option>
          <option value="OFFERING">Services</option>
        </select>
        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-brand-purple text-white font-bold hover:bg-brand-violet"
        >
          Search
        </button>
      </form>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="bg-surface-card rounded-2xl border border-brand-gray shadow-soft overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-xs text-ink-muted">Loading activity logs...</div>
        ) : logs.length === 0 ? (
          <div className="p-12 text-center text-xs text-ink-muted space-y-2">
            <History className="w-8 h-8 mx-auto text-ink-muted/50" />
            <p>No matching administrative activity records found.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-surface-warm border-b border-brand-gray text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
                  <th className="p-4">Timestamp</th>
                  <th className="p-4">Actor</th>
                  <th className="p-4">Action</th>
                  <th className="p-4">Affected Record</th>
                  <th className="p-4">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-gray">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-surface-warm/40">
                    <td className="p-4 font-mono text-[11px] text-ink-muted whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="p-4">
                      <div className="font-semibold text-ink">{log.staffName}</div>
                      <div className="text-[11px] text-ink-muted">{log.staffEmail}</div>
                    </td>
                    <td className="p-4 font-mono font-bold text-brand-purple text-[11px]">
                      {log.action}
                    </td>
                    <td className="p-4 text-ink">
                      {log.entityType}{" "}
                      {(() => {
                        const t = (log.entityType || "").toLowerCase();
                        let href = "";
                        if (t === "booking") href = `/admin/bookings?bookingId=${encodeURIComponent(log.entityId)}`;
                        else if (t === "invoice" || t === "billingsettings") href = "/admin/invoices";
                        else if (t === "weeklyschedule" || t === "leaveexception") href = `/admin/schedules?therapistId=${encodeURIComponent(log.entityId)}`;
                        else if (t === "offering") href = "/admin/offerings";
                        else if (t === "therapist") href = "/admin/therapists";
                        else if (t === "programme") href = "/admin/programmes";
                        return href ? (
                          <Link href={href} className="font-mono text-[11px] text-brand-purple hover:underline">
                            ({log.entityId})
                          </Link>
                        ) : (
                          <span className="font-mono text-[11px] text-ink-muted">({log.entityId})</span>
                        );
                      })()}
                    </td>
                    <td className="p-4 text-ink-muted max-w-xs truncate">
                      {log.details ? JSON.stringify(log.details) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { formatCurrency } from "@/lib/utils";
import type { BillingSettings, InvoiceLineItem, InvoiceRecord } from "@/lib/types";
import {
  FileText,
  ExternalLink,
  Plus,
  Trash2,
  CheckCircle2,
  Settings,
  CreditCard,
  Edit2,
  AlertCircle,
  Lock,
  Mail,
  MessageSquare,
} from "lucide-react";

interface CrmClientOption {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
}

const EMPTY_ITEM = (): InvoiceLineItem => ({
  id: `item-${Math.random().toString(36).slice(2, 8)}`,
  description: "",
  quantity: 1,
  unitPriceINR: 0,
  totalINR: 0,
});

export default function AdminInvoicesPage() {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [clients, setClients] = useState<CrmClientOption[]>([]);
  const [billingSettings, setBillingSettings] = useState<BillingSettings>({
    id: "default",
    taxEnabled: false,
    taxLabel: "Tax",
    taxRatePercent: 0,
    taxRegistrationId: "",
    updatedAt: "",
  });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Create / Edit Draft modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [customerMode, setCustomerMode] = useState<"crm" | "manual">("crm");
  const [selectedClientId, setSelectedClientId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [customInvoiceNumber, setCustomInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState("");
  const [initialAmountReceived, setInitialAmountReceived] = useState("0");
  const [initialPaymentMethod, setInitialPaymentMethod] = useState("upi");
  const [initialPaymentDate, setInitialPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [initialTransactionRef, setInitialTransactionRef] = useState("");
  const [shareWhatsAppInvoice, setShareWhatsAppInvoice] = useState<InvoiceRecord | null>(null);
  const [sharingEmailId, setSharingEmailId] = useState<string | null>(null);
  const [items, setItems] = useState<InvoiceLineItem[]>([EMPTY_ITEM()]);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [applyConfiguredTax, setApplyConfiguredTax] = useState(false);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  // Record Payment modal
  const [paymentModalInvoice, setPaymentModalInvoice] = useState<InvoiceRecord | null>(null);
  const [paymentMethod, setPaymentMethod] = useState("upi");
  const [paymentAmountInput, setPaymentAmountInput] = useState<string>("");
  const [paymentDateInput, setPaymentDateInput] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [paymentRefInput, setPaymentRefInput] = useState<string>("");
  const [recordingPayment, setRecordingPayment] = useState(false);

  // Tax Settings modal
  const [taxModalOpen, setTaxModalOpen] = useState(false);
  const [taxEnabledInput, setTaxEnabledInput] = useState(false);
  const [taxLabelInput, setTaxLabelInput] = useState("Tax");
  const [taxRateInput, setTaxRateInput] = useState(0);
  const [taxRegInput, setTaxRegInput] = useState("");
  const [savingTax, setSavingTax] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const fetchInvoices = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/invoices");
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load invoices");
      }
      setInvoices(data.invoices || []);
      setClients(data.clients || []);
      if (data.billingSettings) {
        setBillingSettings(data.billingSettings);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load invoices");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInvoices();
  }, []);

  const openCreateModal = () => {
    setEditingDraftId(null);
    setCustomerMode(clients.length > 0 ? "crm" : "manual");
    setSelectedClientId("");
    setCustomerName("");
    setCustomerEmail("");
    setCustomerPhone("");
    setCustomerAddress("");
    setCustomInvoiceNumber("");
    setInvoiceDate(new Date().toISOString().slice(0, 10));
    setDueDate("");
    setInitialAmountReceived("0");
    setInitialPaymentMethod("upi");
    setInitialPaymentDate(new Date().toISOString().slice(0, 10));
    setInitialTransactionRef("");
    setItems([EMPTY_ITEM()]);
    setDiscountAmount(0);
    setApplyConfiguredTax(Boolean(billingSettings.taxEnabled && billingSettings.taxRatePercent > 0));
    setNotes("");
    setModalOpen(true);
  };

  const openEditDraftModal = (inv: InvoiceRecord) => {
    setEditingDraftId(inv.id);
    setCustomerMode(inv.clientContactId ? "crm" : "manual");
    setSelectedClientId(inv.clientContactId || "");
    setCustomerName(inv.customerName || "");
    setCustomerEmail(inv.customerEmail || "");
    setCustomerPhone(inv.customerPhone || "");
    setCustomerAddress(inv.customerAddress || "");
    setCustomInvoiceNumber(inv.invoiceNumber || "");
    setInvoiceDate(inv.invoiceDate || new Date().toISOString().slice(0, 10));
    setDueDate(inv.dueDate || "");
    setInitialAmountReceived(
      inv.draftInitialPayment?.amountINR !== undefined ? String(inv.draftInitialPayment.amountINR) : "0"
    );
    setInitialPaymentMethod(inv.draftInitialPayment?.paymentMethod || "upi");
    setInitialPaymentDate(inv.draftInitialPayment?.paymentDate || new Date().toISOString().slice(0, 10));
    setInitialTransactionRef(inv.draftInitialPayment?.transactionReference || "");
    setItems(inv.items && inv.items.length > 0 ? inv.items : [EMPTY_ITEM()]);
    setDiscountAmount(inv.discountAmount || 0);
    setApplyConfiguredTax(Boolean((inv.taxRatePercent || 0) > 0 && billingSettings.taxEnabled));
    setNotes(inv.notes || "");
    setModalOpen(true);
  };

  const handleSelectClient = (clientId: string) => {
    setSelectedClientId(clientId);
    const found = clients.find((c) => c.id === clientId);
    if (found) {
      setCustomerName(found.fullName);
      setCustomerEmail(found.email);
      setCustomerPhone(found.phone || "");
    }
  };

  const updateItem = (idx: number, patch: Partial<InvoiceLineItem>) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const next = { ...item, ...patch };
        next.totalINR = Math.round((Number(next.quantity) || 0) * (Number(next.unitPriceINR) || 0));
        return next;
      })
    );
  };

  const previewTotals = useMemo(() => {
    const subtotal = items.reduce(
      (sum, it) => sum + Math.round((Number(it.quantity) || 0) * (Number(it.unitPriceINR) || 0)),
      0
    );
    const discount = Math.max(0, Math.min(subtotal, Math.round(Number(discountAmount) || 0)));
    const taxable = Math.max(0, subtotal - discount);
    const taxRate =
      applyConfiguredTax && billingSettings.taxEnabled && billingSettings.taxRatePercent > 0
        ? billingSettings.taxRatePercent
        : 0;
    const tax = taxRate > 0 ? Math.round((taxable * taxRate) / 100) : 0;
    return {
      subtotal,
      discount,
      taxRate,
      tax,
      total: taxable + tax,
    };
  }, [items, discountAmount, applyConfiguredTax, billingSettings]);

  const handleSaveInvoice = async (finalize: boolean) => {
    if (!customerName.trim()) {
      alert("Customer name is required.");
      return;
    }
    if (items.some((it) => !it.description.trim() || Number(it.quantity) <= 0)) {
      alert("Every line item requires a description and positive quantity.");
      return;
    }

    const parsedInitial = Math.max(0, Number(initialAmountReceived) || 0);
    if (finalize && parsedInitial > previewTotals.total) {
      alert(`Amount received (₹${parsedInitial}) cannot exceed Grand Total (₹${previewTotals.total}).`);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...(editingDraftId ? { id: editingDraftId, action: "update_draft" } : {}),
        ...(customInvoiceNumber.trim() && !editingDraftId ? { invoiceNumber: customInvoiceNumber.trim() } : {}),
        clientContactId: customerMode === "crm" && selectedClientId ? selectedClientId : undefined,
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: customerAddress.trim(),
        invoiceDate,
        dueDate: dueDate.trim() || undefined,
        items,
        discountAmount,
        applyConfiguredTax,
        notes,
        finalize,
        ...(parsedInitial > 0
          ? {
              initialPayment: {
                amountINR: parsedInitial,
                paymentMethod: initialPaymentMethod,
                paymentDate: initialPaymentDate || invoiceDate,
                transactionReference: initialTransactionRef.trim() || undefined,
              },
            }
          : {}),
      };

      const res = await fetch("/api/admin/invoices", {
        method: editingDraftId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Failed to save invoice");
        return;
      }

      setModalOpen(false);
      showToast(
        finalize
          ? `Invoice ${data.invoice.invoiceNumber} finalized and issued.`
          : `Draft invoice ${data.invoice.invoiceNumber} saved.`
      );
      await fetchInvoices();
    } catch {
      alert("Network error saving invoice.");
    } finally {
      setSaving(false);
    }
  };

  const handleShareEmail = async (inv: InvoiceRecord) => {
    const targetEmail = inv.customerEmail || prompt("Enter customer email address to share this invoice:");
    if (!targetEmail || !targetEmail.includes("@")) return;
    setSharingEmailId(inv.id);
    try {
      const res = await fetch("/api/admin/invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "share_email",
          id: inv.id,
          recipientEmail: targetEmail.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data.error || data.emailResult?.error || "Failed to send invoice email.");
        return;
      }
      showToast(`Invoice ${inv.invoiceNumber} emailed to ${targetEmail}.`);
    } catch {
      alert("Network error sharing invoice via email.");
    } finally {
      setSharingEmailId(null);
    }
  };

  const handleFinalizeDraft = async (inv: InvoiceRecord) => {
    if (!confirm(`Finalize invoice ${inv.invoiceNumber}? Finalized financial records cannot be edited.`)) {
      return;
    }
    try {
      const res = await fetch("/api/admin/invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "finalize", id: inv.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Failed to finalize invoice");
        return;
      }
      showToast(`Invoice ${inv.invoiceNumber} finalized.`);
      await fetchInvoices();
    } catch {
      alert("Network error finalizing invoice.");
    }
  };

  const handleRecordPayment = async () => {
    if (!paymentModalInvoice) return;
    setRecordingPayment(true);
    try {
      const parsedAmount = paymentAmountInput.trim() ? Number(paymentAmountInput) : undefined;
      const res = await fetch("/api/admin/invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "record_payment",
          id: paymentModalInvoice.id,
          paymentMethod,
          ...(parsedAmount !== undefined ? { amountINR: parsedAmount } : {}),
          paymentDate: paymentDateInput,
          transactionReference: paymentRefInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Failed to record payment");
        return;
      }
      showToast(`Payment recorded for ${paymentModalInvoice.invoiceNumber}.`);
      setPaymentModalInvoice(null);
      setPaymentAmountInput("");
      setPaymentRefInput("");
      await fetchInvoices();
    } catch {
      alert("Network error recording payment.");
    } finally {
      setRecordingPayment(false);
    }
  };

  const openTaxModal = () => {
    setTaxEnabledInput(billingSettings.taxEnabled);
    setTaxLabelInput(billingSettings.taxLabel || "Tax");
    setTaxRateInput(billingSettings.taxRatePercent || 0);
    setTaxRegInput(billingSettings.taxRegistrationId || "");
    setTaxModalOpen(true);
  };

  const handleSaveTaxSettings = async () => {
    setSavingTax(true);
    try {
      const res = await fetch("/api/admin/invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_billing_settings",
          taxEnabled: taxEnabledInput,
          taxLabel: taxLabelInput,
          taxRatePercent: taxRateInput,
          taxRegistrationId: taxRegInput,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Failed to update tax settings");
        return;
      }
      setBillingSettings(data.billingSettings);
      setTaxModalOpen(false);
      showToast("Invoice tax settings saved.");
    } catch {
      alert("Network error saving tax settings.");
    } finally {
      setSavingTax(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 bg-brand-purple text-white px-5 py-3 rounded-2xl shadow-lg text-xs flex items-center gap-2 border border-brand-orange/40">
          <CheckCircle2 className="w-4 h-4 text-brand-orange" />
          <span>{toast}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-brand-gray pb-4">
        <div>
          <h2 className="text-2xl font-bold text-ink">Invoices &amp; Billing Ledger (INR)</h2>
          <p className="text-xs text-ink-muted mt-1">
            Create standalone clinic invoices, finalize drafts, record explicit payments, and print official PDFs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openTaxModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-brand-gray bg-white text-xs font-semibold text-ink hover:bg-surface-warm transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-brand-purple" />
            <span>Tax Settings</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-purple text-white text-xs font-bold hover:bg-brand-violet transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Create Invoice</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Invoices Table */}
      <div className="bg-surface-card rounded-2xl border border-brand-gray shadow-soft overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-xs text-ink-muted">Loading invoices...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-surface-warm border-b border-brand-gray text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
                  <th className="p-4">Invoice #</th>
                  <th className="p-4">Date</th>
                  <th className="p-4">Customer</th>
                  <th className="p-4">Source</th>
                  <th className="p-4">Total (INR)</th>
                  <th className="p-4">Status</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-gray">
                {invoices.map((inv) => {
                  const isPaid = inv.paymentStatus === "paid" || inv.status === "paid";
                  const isDraft = inv.status === "draft";
                  return (
                    <tr key={inv.id} className="hover:bg-surface-warm/40 transition-colors">
                      <td className="p-4 font-mono font-bold text-ink">
                        {inv.invoiceNumber}
                      </td>
                      <td className="p-4 text-ink-muted">
                        {inv.invoiceDate || (inv.issuedAt || inv.createdAt).slice(0, 10)}
                      </td>
                      <td className="p-4">
                        <div className="font-semibold text-ink">{inv.customerName || "Client"}</div>
                        {inv.customerEmail && (
                          <div className="text-[11px] text-ink-muted">{inv.customerEmail}</div>
                        )}
                      </td>
                      <td className="p-4 text-ink-muted">
                        {inv.bookingId ? (
                          <Link
                            href={`/admin/bookings?bookingId=${encodeURIComponent(inv.bookingId)}`}
                            className="font-mono text-[11px] px-2 py-0.5 bg-brand-lavender/40 text-brand-purple rounded hover:underline inline-block"
                          >
                            Booking Linked
                          </Link>
                        ) : (
                          <span className="text-[11px] px-2 py-0.5 bg-surface-warm border border-brand-gray rounded">
                            Manual Invoice
                          </span>
                        )}
                      </td>
                      <td className="p-4 font-bold text-ink">
                        {formatCurrency(inv.totalAmount, "INR")}
                      </td>
                      <td className="p-4">
                        <div className="flex flex-wrap gap-1.5">
                          {isDraft ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 text-gray-700 border border-gray-200">
                              Draft
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand-lavender/50 text-brand-purple border border-brand-purple/20">
                              Issued
                            </span>
                          )}
                          {!isDraft && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                isPaid
                                  ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                  : "bg-amber-100 text-amber-800 border border-amber-200"
                              }`}
                            >
                              {isPaid ? "Paid" : "Payment Pending"}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-4 text-right">
                        <div className="inline-flex items-center gap-2 justify-end flex-wrap">
                          {isDraft && !inv.bookingId && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditDraftModal(inv)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-brand-gray bg-white text-[11px] font-semibold text-ink hover:bg-surface-warm"
                              >
                                <Edit2 className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleFinalizeDraft(inv)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-purple text-white text-[11px] font-semibold hover:bg-brand-violet"
                              >
                                <Lock className="w-3 h-3" />
                                <span>Finalize</span>
                              </button>
                            </>
                          )}

                          {!isDraft && !isPaid && !inv.bookingId && (
                            <button
                              type="button"
                              onClick={() => {
                                setPaymentModalInvoice(inv);
                                setPaymentMethod("upi");
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-700"
                            >
                              <CreditCard className="w-3 h-3" />
                              <span>Record Payment</span>
                            </button>
                          )}

                          <a
                            href={`/api/invoices/${encodeURIComponent(inv.invoiceNumber)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-brand-gray bg-white text-[11px] font-semibold text-brand-purple hover:bg-brand-lavender/30"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Preview / A4 PDF</span>
                          </a>
                          <button
                            type="button"
                            disabled={sharingEmailId === inv.id}
                            onClick={() => handleShareEmail(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-brand-gray bg-white text-[11px] font-semibold text-ink hover:bg-surface-warm disabled:opacity-50"
                          >
                            <Mail className="w-3 h-3" />
                            <span>{sharingEmailId === inv.id ? "Sending..." : "Email"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShareWhatsAppInvoice(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>WhatsApp</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {invoices.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-12 text-center text-ink-muted">
                      No invoices yet. Click &ldquo;Create Invoice&rdquo; to issue a new INR invoice.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Draft Invoice Modal */}
      {modalOpen && (
        <div className="fixed inset-0 bg-ink/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-brand-gray space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-brand-gray pb-3">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-brand-purple" />
                <h3 className="text-lg font-bold text-ink">
                  {editingDraftId ? "Edit Draft Invoice" : "Create New Invoice (INR)"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-xs text-ink-muted hover:text-ink"
              >
                Close
              </button>
            </div>

            {/* Customer Selection */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setCustomerMode("crm")}
                  className={`px-3 py-1.5 rounded-lg font-semibold ${
                    customerMode === "crm"
                      ? "bg-brand-purple text-white"
                      : "bg-surface-warm text-ink-muted"
                  }`}
                >
                  Select CRM Customer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomerMode("manual");
                    setSelectedClientId("");
                  }}
                  className={`px-3 py-1.5 rounded-lg font-semibold ${
                    customerMode === "manual"
                      ? "bg-brand-purple text-white"
                      : "bg-surface-warm text-ink-muted"
                  }`}
                >
                  Enter Customer Manually
                </button>
              </div>

              {customerMode === "crm" && (
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">CRM Customer</label>
                  <select
                    value={selectedClientId}
                    onChange={(e) => handleSelectClient(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-brand-gray text-xs"
                  >
                    <option value="">-- Choose existing customer --</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName} ({c.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-ink mb-1">Customer Name *</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-ink mb-1">Invoice Date *</label>
                  <input
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-ink mb-1">Email</label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-ink mb-1">Phone</label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                  />
                </div>
                {!editingDraftId && (
                  <div>
                    <label className="block font-semibold text-ink mb-1">
                      Invoice Number (Optional)
                    </label>
                    <input
                      type="text"
                      value={customInvoiceNumber}
                      onChange={(e) => setCustomInvoiceNumber(e.target.value)}
                      placeholder="Auto-generated if left blank"
                      className="w-full px-3 py-2 rounded-xl border border-brand-gray font-mono"
                    />
                  </div>
                )}
                <div className={editingDraftId ? "sm:col-span-2" : ""}>
                  <label className="block font-semibold text-ink mb-1">Address (Optional)</label>
                  <input
                    type="text"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="Street, city, PIN"
                    className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                  />
                </div>
              </div>
            </div>

            {/* Line Items */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-ink">Services / Line Items (INR)</span>
                <button
                  type="button"
                  onClick={() => setItems((prev) => [...prev, EMPTY_ITEM()])}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-purple hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Item</span>
                </button>
              </div>

              <div className="space-y-2">
                {items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="grid grid-cols-12 gap-2 items-center bg-surface-warm/60 p-2.5 rounded-xl border border-brand-gray text-xs"
                  >
                    <input
                      type="text"
                      placeholder="Service / item description"
                      value={item.description}
                      onChange={(e) => updateItem(idx, { description: e.target.value })}
                      className="col-span-6 px-2.5 py-1.5 rounded-lg border border-brand-gray bg-white"
                    />
                    <input
                      type="number"
                      min={1}
                      placeholder="Qty"
                      value={item.quantity}
                      onChange={(e) => updateItem(idx, { quantity: Number(e.target.value) })}
                      className="col-span-2 px-2.5 py-1.5 rounded-lg border border-brand-gray bg-white text-right"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Unit ₹"
                      value={item.unitPriceINR}
                      onChange={(e) => updateItem(idx, { unitPriceINR: Number(e.target.value) })}
                      className="col-span-3 px-2.5 py-1.5 rounded-lg border border-brand-gray bg-white text-right"
                    />
                    <button
                      type="button"
                      disabled={items.length <= 1}
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="col-span-1 flex justify-center text-red-500 disabled:opacity-30"
                      aria-label="Remove item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Discount, Tax & Totals */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-brand-gray text-xs">
              <div className="space-y-3">
                <div>
                  <label className="block font-semibold text-ink mb-1">Discount (₹ INR)</label>
                  <input
                    type="number"
                    min={0}
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(Math.max(0, Number(e.target.value)))}
                    className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                  />
                </div>

                {billingSettings.taxEnabled && billingSettings.taxRatePercent > 0 ? (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyConfiguredTax}
                      onChange={(e) => setApplyConfiguredTax(e.target.checked)}
                    />
                    <span>
                      Apply {billingSettings.taxLabel} ({billingSettings.taxRatePercent}%)
                    </span>
                  </label>
                ) : (
                  <p className="text-[11px] text-ink-muted">
                    No tax rate configured. Configure under Tax Settings if applicable.
                  </p>
                )}

                <div>
                  <label className="block font-semibold text-ink mb-1">Due Date (Optional)</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                  />
                </div>

                <div className="bg-canvas-light rounded-2xl p-3.5 border border-brand-gray space-y-3">
                  <div className="text-xs font-bold text-ink">Initial Payment (Optional on Issuance)</div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-ink mb-1">Amount Received (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={initialAmountReceived}
                        onChange={(e) => setInitialAmountReceived(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-brand-gray bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-ink mb-1">Payment Method</label>
                      <select
                        value={initialPaymentMethod}
                        onChange={(e) => setInitialPaymentMethod(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-brand-gray bg-white"
                      >
                        <option value="upi">UPI</option>
                        <option value="cash">Cash</option>
                        <option value="card">Card</option>
                        <option value="bank_transfer">Bank Transfer</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-ink mb-1">Payment Date</label>
                      <input
                        type="date"
                        value={initialPaymentDate}
                        onChange={(e) => setInitialPaymentDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-brand-gray bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-ink mb-1">Transaction Ref (Optional)</label>
                      <input
                        type="text"
                        placeholder="UTR / Receipt #"
                        value={initialTransactionRef}
                        onChange={(e) => setInitialTransactionRef(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-brand-gray bg-white"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-ink mb-1">Notes</label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional billing notes..."
                    className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                  />
                </div>
              </div>

              <div className="bg-surface-warm rounded-2xl p-4 border border-brand-gray space-y-2 h-fit">
                <div className="flex justify-between">
                  <span className="text-ink-muted">Subtotal</span>
                  <span className="font-semibold">{formatCurrency(previewTotals.subtotal, "INR")}</span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Discount</span>
                  <span>-{formatCurrency(previewTotals.discount, "INR")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-muted">
                    {billingSettings.taxLabel} ({previewTotals.taxRate}%)
                  </span>
                  <span>{formatCurrency(previewTotals.tax, "INR")}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-brand-purple border-t border-brand-gray pt-2">
                  <span>Grand Total (INR)</span>
                  <span>{formatCurrency(previewTotals.total, "INR")}</span>
                </div>
                <div className="flex justify-between text-xs text-emerald-700">
                  <span>Paid Amount</span>
                  <span className="font-semibold">
                    {formatCurrency(Math.min(previewTotals.total, Math.max(0, Number(initialAmountReceived) || 0)), "INR")}
                  </span>
                </div>
                <div className="flex justify-between text-xs font-bold text-amber-700 border-t border-brand-gray pt-1.5">
                  <span>Pending Amount</span>
                  <span>
                    {formatCurrency(
                      Math.max(0, previewTotals.total - Math.max(0, Number(initialAmountReceived) || 0)),
                      "INR"
                    )}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-brand-gray">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveInvoice(false)}
                className="px-4 py-2.5 rounded-xl border border-brand-gray bg-white text-xs font-semibold text-ink hover:bg-surface-warm"
              >
                Save as Draft
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveInvoice(true)}
                className="px-5 py-2.5 rounded-xl bg-brand-purple text-white text-xs font-bold hover:bg-brand-violet"
              >
                Finalize &amp; Issue Invoice
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {paymentModalInvoice && (
        <div className="fixed inset-0 bg-ink/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-brand-gray space-y-4">
            <h3 className="text-base font-bold text-ink">
              Record Payment — {paymentModalInvoice.invoiceNumber}
            </h3>
            <div className="text-xs text-ink-muted space-y-1 bg-canvas-light p-3 rounded-xl border border-brand-gray">
              <div className="flex justify-between">
                <span>Invoice Total:</span>
                <strong className="text-ink">{formatCurrency(paymentModalInvoice.totalAmount, "INR")}</strong>
              </div>
              <div className="flex justify-between">
                <span>Already Paid:</span>
                <strong className="text-emerald-700">{formatCurrency(paymentModalInvoice.paidAmount ?? 0, "INR")}</strong>
              </div>
              <div className="flex justify-between border-t border-brand-gray pt-1">
                <span>Pending Balance:</span>
                <strong className="text-amber-700">
                  {formatCurrency(
                    paymentModalInvoice.pendingAmount ??
                      Math.max(0, paymentModalInvoice.totalAmount - (paymentModalInvoice.paidAmount ?? 0)),
                    "INR"
                  )}
                </strong>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-ink mb-1">Amount Received (₹)</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  placeholder={String(
                    paymentModalInvoice.pendingAmount ??
                      Math.max(0, paymentModalInvoice.totalAmount - (paymentModalInvoice.paidAmount ?? 0))
                  )}
                  value={paymentAmountInput}
                  onChange={(e) => setPaymentAmountInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                />
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Payment Date</label>
                <input
                  type="date"
                  value={paymentDateInput}
                  onChange={(e) => setPaymentDateInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-ink mb-1">Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                >
                  <option value="upi">UPI</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Transaction Ref (Optional)</label>
                <input
                  type="text"
                  placeholder="UTR / Receipt #"
                  value={paymentRefInput}
                  onChange={(e) => setPaymentRefInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-brand-gray"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPaymentModalInvoice(null)}
                className="px-4 py-2 rounded-xl border border-brand-gray text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={recordingPayment}
                onClick={handleRecordPayment}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
              >
                {recordingPayment ? "Recording..." : "Confirm Payment Received"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Manual Download & Share Modal */}
      {shareWhatsAppInvoice && (
        <div className="fixed inset-0 bg-ink/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-brand-gray space-y-4 text-xs">
            <h3 className="text-base font-bold text-ink">
              Share Invoice via WhatsApp — {shareWhatsAppInvoice.invoiceNumber}
            </h3>
            <p className="text-ink-muted leading-relaxed">
              1. Open and save the A4 PDF to attach it directly.<br />
              2. Launch WhatsApp with the pre-filled invoice summary below.
            </p>
            <div className="flex flex-col gap-2 pt-1">
              <a
                href={`/api/invoices/${encodeURIComponent(shareWhatsAppInvoice.invoiceNumber)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full text-center px-4 py-2.5 rounded-xl border border-brand-purple text-brand-purple font-bold hover:bg-brand-lavender/30"
              >
                Step 1: Open / Save A4 PDF
              </a>
              <a
                href={`https://wa.me/${(shareWhatsAppInvoice.customerPhone || "").replace(/[^\d]/g, "")}?text=${encodeURIComponent(
                  `Auro Perfect Vision (APV)\nInvoice: ${shareWhatsAppInvoice.invoiceNumber}\nPatient: ${shareWhatsAppInvoice.customerName || "Client"}\nDate: ${shareWhatsAppInvoice.invoiceDate || shareWhatsAppInvoice.issuedAt.slice(0, 10)}\nTotal Amount (INR): ₹${Math.round(shareWhatsAppInvoice.totalAmount || 0).toLocaleString("en-IN")}\nStatus: ${shareWhatsAppInvoice.paymentStatus === "paid" || shareWhatsAppInvoice.status === "paid" ? "Paid" : "Payment Pending"}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full text-center px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700"
              >
                Step 2: Open WhatsApp Share
              </a>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShareWhatsAppInvoice(null)}
                className="px-4 py-2 rounded-xl border border-brand-gray font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tax Settings Modal */}
      {taxModalOpen && (
        <div className="fixed inset-0 bg-ink/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-brand-gray space-y-4 text-xs">
            <h3 className="text-base font-bold text-ink">Invoice Tax Configuration</h3>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={taxEnabledInput}
                onChange={(e) => setTaxEnabledInput(e.target.checked)}
              />
              <span className="font-semibold text-ink">Enable optional tax on new invoices</span>
            </label>
            <div>
              <label className="block font-semibold text-ink mb-1">Tax Label (e.g. GST)</label>
              <input
                type="text"
                value={taxLabelInput}
                onChange={(e) => setTaxLabelInput(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-brand-gray"
              />
            </div>
            <div>
              <label className="block font-semibold text-ink mb-1">Tax Rate (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={taxRateInput}
                onChange={(e) => setTaxRateInput(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-brand-gray"
              />
            </div>
            <div>
              <label className="block font-semibold text-ink mb-1">Tax Registration ID (Optional)</label>
              <input
                type="text"
                value={taxRegInput}
                onChange={(e) => setTaxRegInput(e.target.value)}
                placeholder="Enter only if applicable"
                className="w-full px-3 py-2 rounded-xl border border-brand-gray"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTaxModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-brand-gray font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingTax}
                onClick={handleSaveTaxSettings}
                className="px-4 py-2 rounded-xl bg-brand-purple text-white font-bold"
              >
                {savingTax ? "Saving..." : "Save Settings"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

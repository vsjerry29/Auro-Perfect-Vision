import crypto from "crypto";
import { isMySQLConfigured } from "./mysql";
import * as db from "./mysql-db";
import { getAllBookings, logEffectiveAuditEvent } from "./cms";
import type { BillingSettings, Booking, InvoiceLineItem, InvoiceRecord } from "@/lib/types";

const globalInvoicesState = globalThis as typeof globalThis & {
  __apvInvoicesStore?: InvoiceRecord[];
  __apvBillingSettings?: BillingSettings;
};

function getInvoicesMemoryStore(): InvoiceRecord[] {
  if (!globalInvoicesState.__apvInvoicesStore) {
    globalInvoicesState.__apvInvoicesStore = [];
  }
  return globalInvoicesState.__apvInvoicesStore;
}

const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  id: "default",
  taxEnabled: false,
  taxLabel: "Tax",
  taxRatePercent: 0,
  taxRegistrationId: "",
  updatedAt: new Date().toISOString(),
};

function isBookingPaid(b: Booking): boolean {
  return b.paymentStatus === "paid";
}

export function normalizeInvoiceLineItems(items: unknown): InvoiceLineItem[] {
  if (!Array.isArray(items)) {
    throw new Error("At least one invoice line item is required.");
  }
  const normalized: InvoiceLineItem[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const description = typeof item.description === "string" ? item.description.trim() : "";
    const quantity = Number(item.quantity);
    const unitPriceINR = Number(item.unitPriceINR ?? item.unitPrice);

    if (!description) {
      throw new Error("Every line item must include a description.");
    }
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000) {
      throw new Error("Line item quantity must be between 1 and 1000.");
    }
    if (!Number.isFinite(unitPriceINR) || unitPriceINR < 0 || unitPriceINR > 10000000) {
      throw new Error("Line item unit price (INR) must be a valid non-negative number.");
    }
    const roundedQty = Math.round(quantity * 100) / 100;
    const roundedUnitPrice = Math.round(unitPriceINR);
    const totalINR = Math.round(roundedQty * roundedUnitPrice);

    normalized.push({
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `item-${crypto.randomUUID().slice(0, 8)}`,
      description,
      quantity: roundedQty,
      unitPriceINR: roundedUnitPrice,
      totalINR,
    });
  }

  if (normalized.length === 0) {
    throw new Error("At least one valid invoice line item is required.");
  }
  return normalized;
}

export function computeInvoiceTotals(
  items: InvoiceLineItem[],
  rawDiscount: number,
  taxEnabled: boolean,
  rawTaxRatePercent: number
): {
  subtotalAmount: number;
  discountAmount: number;
  taxRatePercent: number;
  taxAmount: number;
  totalAmount: number;
} {
  const subtotalAmount = items.reduce((sum, item) => sum + item.totalINR, 0);
  const discountAmount = Math.max(0, Math.min(subtotalAmount, Math.round(Number(rawDiscount) || 0)));
  const taxableAmount = Math.max(0, subtotalAmount - discountAmount);
  const taxRatePercent =
    taxEnabled && Number.isFinite(rawTaxRatePercent) && rawTaxRatePercent > 0 && rawTaxRatePercent <= 100
      ? Math.round(rawTaxRatePercent * 100) / 100
      : 0;
  const taxAmount = taxRatePercent > 0 ? Math.round((taxableAmount * taxRatePercent) / 100) : 0;
  const totalAmount = taxableAmount + taxAmount;

  return {
    subtotalAmount,
    discountAmount,
    taxRatePercent,
    taxAmount,
    totalAmount,
  };
}

function bookingToInvoiceRecord(b: Booking): InvoiceRecord {
  const paid = isBookingPaid(b);
  const seats = b.seatsBooked || 1;
  const items: InvoiceLineItem[] = [
    {
      id: `item-${b.id}`,
      description: `${b.offeringTitle} (${b.date} • ${b.timeSlot} IST)`,
      quantity: seats,
      unitPriceINR: Math.round((b.totalAmount || 0) / Math.max(1, seats)),
      totalINR: Math.round(b.totalAmount || 0),
    },
  ];
  return {
    id: `inv-${b.id}`,
    bookingId: b.id,
    invoiceNumber: b.invoiceNumber || `INV-${b.bookingReference}`,
    customerName: b.clientName,
    customerEmail: b.clientEmail,
    customerPhone: b.clientPhone,
    invoiceDate: (b.offlineConfirmedAt || b.createdAt).slice(0, 10),
    items,
    subtotalAmount: Math.round(b.totalAmount || 0),
    discountAmount: 0,
    taxAmount: 0,
    totalAmount: Math.round(b.totalAmount || 0),
    currency: "INR",
    status: paid ? "paid" : "issued",
    paymentStatus: paid ? "paid" : "unpaid",
    paymentMethod: b.paymentMethod,
    paidAt: b.offlineConfirmedAt,
    issuedAt: b.offlineConfirmedAt || b.createdAt,
    createdAt: b.createdAt,
  };
}

export async function getEffectiveBillingSettings(): Promise<BillingSettings> {
  if (isMySQLConfigured()) {
    return (await db.dbGetBillingSettings()) || DEFAULT_BILLING_SETTINGS;
  }
  return globalInvoicesState.__apvBillingSettings || DEFAULT_BILLING_SETTINGS;
}

export async function saveEffectiveBillingSettings(
  input: Partial<BillingSettings>,
  staff: { userId: string; email?: string; fullName: string }
): Promise<BillingSettings> {
  const current = await getEffectiveBillingSettings();
  const taxEnabled = Boolean(input.taxEnabled);
  const taxRatePercent = taxEnabled
    ? Math.max(0, Math.min(100, Math.round((Number(input.taxRatePercent) || 0) * 100) / 100))
    : 0;
  const next: BillingSettings = {
    id: "default",
    taxEnabled,
    taxLabel: (typeof input.taxLabel === "string" && input.taxLabel.trim()) ? input.taxLabel.trim().slice(0, 40) : (current.taxLabel || "Tax"),
    taxRatePercent,
    taxRegistrationId: typeof input.taxRegistrationId === "string" ? input.taxRegistrationId.trim().slice(0, 64) : (current.taxRegistrationId || ""),
    updatedAt: new Date().toISOString(),
  };

  if (isMySQLConfigured()) {
    await db.dbSaveBillingSettings(next);
  } else {
    globalInvoicesState.__apvBillingSettings = next;
  }

  await logEffectiveAuditEvent({
    staffId: staff.userId,
    staffEmail: staff.email || "",
    staffName: staff.fullName,
    action: "BILLING_SETTINGS_UPDATED",
    entityType: "BillingSettings",
    entityId: "default",
    details: { message: `Updated invoice tax settings (enabled=${next.taxEnabled}, rate=${next.taxRatePercent}%)` },
  });
  return next;
}

export async function getEffectiveInvoices(): Promise<InvoiceRecord[]> {
  if (isMySQLConfigured()) {
    const [storedInvoices, bookings] = await Promise.all([
      db.dbGetAllInvoices(),
      db.dbGetAllBookings(),
    ]);
    const bookingIdsWithStoredInvoice = new Set(
      storedInvoices.map((inv) => inv.bookingId).filter(Boolean) as string[]
    );
    const derivedFromBookings = bookings
      .filter((b) => (b.invoiceIssued || b.invoiceNumber || isBookingPaid(b)) && !bookingIdsWithStoredInvoice.has(b.id))
      .map(bookingToInvoiceRecord);

    return [...storedInvoices, ...derivedFromBookings].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  const stored = getInvoicesMemoryStore();
  const storedBookingIds = new Set(stored.map((inv) => inv.bookingId).filter(Boolean) as string[]);
  const bookings = getAllBookings();
  const derived = bookings
    .filter((b) => (b.invoiceIssued || b.invoiceNumber || isBookingPaid(b)) && !storedBookingIds.has(b.id))
    .map(bookingToInvoiceRecord);

  return [...stored, ...derived].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function getEffectiveInvoiceByIdOrNumber(idOrNumber: string): Promise<InvoiceRecord | null> {
  const key = idOrNumber.trim();
  if (!key) return null;

  if (isMySQLConfigured()) {
    const byId = await db.dbGetInvoiceById(key);
    if (byId) return byId;
    const byNum = await db.dbGetInvoiceByNumber(key);
    if (byNum) return byNum;
    const byBooking = await db.dbGetInvoiceByBookingId(key);
    if (byBooking) return byBooking;

    const allBookings = await db.dbGetAllBookings();
    const b = allBookings.find(
      (item) =>
        item.id === key ||
        item.bookingReference.toLowerCase() === key.toLowerCase() ||
        item.invoiceNumber?.toLowerCase() === key.toLowerCase()
    );
    return b ? bookingToInvoiceRecord(b) : null;
  }

  const all = await getEffectiveInvoices();
  return (
    all.find(
      (inv) =>
        inv.id === key ||
        inv.invoiceNumber.toLowerCase() === key.toLowerCase() ||
        inv.bookingId === key
    ) || null
  );
}

async function generateUniqueInvoiceNumber(): Promise<string> {
  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < 6; attempt++) {
    const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
    const candidate = `APV-INV-${year}-${suffix}`;
    if (isMySQLConfigured()) {
      const existing = await db.dbGetInvoiceByNumber(candidate);
      if (!existing) return candidate;
    } else {
      const exists = getInvoicesMemoryStore().some((i) => i.invoiceNumber === candidate);
      if (!exists) return candidate;
    }
  }
  return `APV-INV-${year}-${Date.now().toString(36).toUpperCase()}`;
}

export interface ManualInvoiceInput {
  invoiceNumber?: string;
  clientContactId?: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  customerAddress?: string;
  invoiceDate?: string;
  items: unknown;
  discountAmount?: number;
  applyConfiguredTax?: boolean;
  notes?: string;
  finalize?: boolean;
}

export async function createEffectiveManualInvoice(
  input: ManualInvoiceInput,
  staff: { userId: string; email?: string; fullName: string }
): Promise<InvoiceRecord> {
  const customerName = (input.customerName || "").trim();
  if (!customerName) {
    throw new Error("Customer name is required.");
  }

  const items = normalizeInvoiceLineItems(input.items);
  const billingSettings = await getEffectiveBillingSettings();
  const applyTax = Boolean(input.applyConfiguredTax && billingSettings.taxEnabled && billingSettings.taxRatePercent > 0);
  const totals = computeInvoiceTotals(
    items,
    Number(input.discountAmount) || 0,
    applyTax,
    billingSettings.taxRatePercent
  );

  let invoiceNumber = (input.invoiceNumber || "").trim();
  if (invoiceNumber) {
    if (isMySQLConfigured()) {
      const dup = await db.dbGetInvoiceByNumber(invoiceNumber);
      if (dup) {
        throw new Error(`DUPLICATE_INVOICE: Invoice number ${invoiceNumber} already exists.`);
      }
    } else if (getInvoicesMemoryStore().some((i) => i.invoiceNumber.toLowerCase() === invoiceNumber.toLowerCase())) {
      throw new Error(`DUPLICATE_INVOICE: Invoice number ${invoiceNumber} already exists.`);
    }
  } else {
    invoiceNumber = await generateUniqueInvoiceNumber();
  }

  const now = new Date().toISOString();
  const invoiceDate =
    typeof input.invoiceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.invoiceDate.trim())
      ? input.invoiceDate.trim()
      : now.slice(0, 10);
  const isFinalized = Boolean(input.finalize);

  const record: InvoiceRecord = {
    id: `inv-${crypto.randomUUID().slice(0, 12)}`,
    invoiceNumber,
    clientContactId: input.clientContactId?.trim() || undefined,
    customerName,
    customerEmail: input.customerEmail?.trim() || undefined,
    customerPhone: input.customerPhone?.trim() || undefined,
    customerAddress: input.customerAddress?.trim() || undefined,
    invoiceDate,
    items,
    subtotalAmount: totals.subtotalAmount,
    discountAmount: totals.discountAmount,
    taxLabel: applyTax ? billingSettings.taxLabel : undefined,
    taxRatePercent: totals.taxRatePercent,
    taxAmount: totals.taxAmount,
    totalAmount: totals.totalAmount,
    currency: "INR",
    status: isFinalized ? "issued" : "draft",
    paymentStatus: "unpaid",
    notes: input.notes?.trim() || undefined,
    issuedAt: now,
    finalizedAt: isFinalized ? now : undefined,
    finalizedByStaffName: isFinalized ? staff.fullName : undefined,
    createdByStaffId: staff.userId,
    createdByStaffName: staff.fullName,
    createdAt: now,
  };

  if (isMySQLConfigured()) {
    await db.dbSaveInvoice(record);
  } else {
    getInvoicesMemoryStore().unshift(record);
  }

  await logEffectiveAuditEvent({
    staffId: staff.userId,
    staffEmail: staff.email || "",
    staffName: staff.fullName,
    action: isFinalized ? "INVOICE_FINALIZED" : "INVOICE_DRAFT_CREATED",
    entityType: "Invoice",
    entityId: record.id,
    details: { message: `${isFinalized ? "Issued" : "Created draft"} invoice ${record.invoiceNumber} for ${record.customerName} (₹${record.totalAmount})` },
  });

  return record;
}

export async function updateEffectiveDraftInvoice(
  id: string,
  input: ManualInvoiceInput,
  staff: { userId: string; email?: string; fullName: string }
): Promise<InvoiceRecord> {
  const existing = await getEffectiveInvoiceByIdOrNumber(id);
  if (!existing) {
    throw new Error("INVOICE_NOT_FOUND: Invoice not found.");
  }
  if (existing.status !== "draft") {
    throw new Error("INVOICE_FINALIZED: Finalized or paid invoices cannot be edited.");
  }

  const customerName = (input.customerName || "").trim();
  if (!customerName) {
    throw new Error("Customer name is required.");
  }

  const items = normalizeInvoiceLineItems(input.items);
  const billingSettings = await getEffectiveBillingSettings();
  const applyTax = Boolean(input.applyConfiguredTax && billingSettings.taxEnabled && billingSettings.taxRatePercent > 0);
  const totals = computeInvoiceTotals(
    items,
    Number(input.discountAmount) || 0,
    applyTax,
    billingSettings.taxRatePercent
  );

  const now = new Date().toISOString();
  const isFinalized = Boolean(input.finalize);
  const updated: InvoiceRecord = {
    ...existing,
    clientContactId: input.clientContactId?.trim() || existing.clientContactId,
    customerName,
    customerEmail: input.customerEmail?.trim() || undefined,
    customerPhone: input.customerPhone?.trim() || undefined,
    customerAddress: input.customerAddress?.trim() || existing.customerAddress,
    invoiceDate:
      typeof input.invoiceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.invoiceDate.trim())
        ? input.invoiceDate.trim()
        : existing.invoiceDate || now.slice(0, 10),
    items,
    subtotalAmount: totals.subtotalAmount,
    discountAmount: totals.discountAmount,
    taxLabel: applyTax ? billingSettings.taxLabel : undefined,
    taxRatePercent: totals.taxRatePercent,
    taxAmount: totals.taxAmount,
    totalAmount: totals.totalAmount,
    status: isFinalized ? "issued" : "draft",
    notes: input.notes?.trim() || undefined,
    finalizedAt: isFinalized ? now : undefined,
    finalizedByStaffName: isFinalized ? staff.fullName : undefined,
  };

  if (isMySQLConfigured()) {
    await db.dbSaveInvoice(updated);
  } else {
    const store = getInvoicesMemoryStore();
    const idx = store.findIndex((i) => i.id === existing.id);
    if (idx !== -1) store[idx] = updated;
    else store.unshift(updated);
  }

  await logEffectiveAuditEvent({
    staffId: staff.userId,
    staffEmail: staff.email || "",
    staffName: staff.fullName,
    action: isFinalized ? "INVOICE_FINALIZED" : "INVOICE_DRAFT_UPDATED",
    entityType: "Invoice",
    entityId: updated.id,
    details: { message: `${isFinalized ? "Finalized" : "Updated draft"} invoice ${updated.invoiceNumber} (₹${updated.totalAmount})` },
  });

  return updated;
}

export async function finalizeEffectiveInvoice(
  id: string,
  staff: { userId: string; email?: string; fullName: string }
): Promise<InvoiceRecord> {
  const existing = await getEffectiveInvoiceByIdOrNumber(id);
  if (!existing) {
    throw new Error("INVOICE_NOT_FOUND: Invoice not found.");
  }
  if (existing.status !== "draft") {
    throw new Error("INVOICE_FINALIZED: Invoice is already finalized.");
  }

  const now = new Date().toISOString();
  const updated: InvoiceRecord = {
    ...existing,
    status: "issued",
    issuedAt: now,
    finalizedAt: now,
    finalizedByStaffName: staff.fullName,
  };

  if (isMySQLConfigured()) {
    await db.dbSaveInvoice(updated);
  } else {
    const store = getInvoicesMemoryStore();
    const idx = store.findIndex((i) => i.id === existing.id);
    if (idx !== -1) store[idx] = updated;
  }

  await logEffectiveAuditEvent({
    staffId: staff.userId,
    staffEmail: staff.email || "",
    staffName: staff.fullName,
    action: "INVOICE_FINALIZED",
    entityType: "Invoice",
    entityId: updated.id,
    details: { message: `Finalized invoice ${updated.invoiceNumber} for ${updated.customerName} (₹${updated.totalAmount})` },
  });

  return updated;
}

export async function recordEffectiveInvoicePayment(
  id: string,
  paymentMethod: string,
  staff: { userId: string; email?: string; fullName: string }
): Promise<InvoiceRecord> {
  const existing = await getEffectiveInvoiceByIdOrNumber(id);
  if (!existing) {
    throw new Error("INVOICE_NOT_FOUND: Invoice not found.");
  }
  if (existing.status === "draft") {
    throw new Error("INVOICE_DRAFT: Finalize the draft invoice before recording payment.");
  }
  if (existing.paymentStatus === "paid" || existing.status === "paid") {
    throw new Error("INVOICE_ALREADY_PAID: Payment has already been recorded for this invoice.");
  }

  const method = (paymentMethod || "").trim();
  const allowedMethods = new Set(["cash", "upi", "card", "bank_transfer", "offline", "razorpay"]);
  if (!allowedMethods.has(method)) {
    throw new Error("Invalid payment method.");
  }

  const now = new Date().toISOString();
  const updated: InvoiceRecord = {
    ...existing,
    status: "paid",
    paymentStatus: "paid",
    paymentMethod: method,
    paidAt: now,
    paidByStaff: staff.fullName,
  };

  if (isMySQLConfigured()) {
    await db.dbSaveInvoice(updated);
  } else {
    const store = getInvoicesMemoryStore();
    const idx = store.findIndex((i) => i.id === existing.id);
    if (idx !== -1) store[idx] = updated;
    else store.unshift(updated);
  }

  await logEffectiveAuditEvent({
    staffId: staff.userId,
    staffEmail: staff.email || "",
    staffName: staff.fullName,
    action: "INVOICE_PAYMENT_RECORDED",
    entityType: "Invoice",
    entityId: updated.id,
    details: { message: `Recorded ${method.toUpperCase()} payment for invoice ${updated.invoiceNumber} (₹${updated.totalAmount})` },
  });

  return updated;
}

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
  documentType: "invoice",
  clinicName: "Auro Perfect Vision (APV)",
  clinicAddress: "Tresor Nursing Home, 9, St Louis Street, White Town, Puducherry – 605001, India",
  clinicPhone: "+91 94897 63451",
  clinicEmail: "auroperfectvision@gmail.com",
  clinicWebsite: "auroperfectvision.com",
  paymentTerms: "Payment due upon receipt unless otherwise agreed.",
  updatedAt: new Date().toISOString(),
};

export function numberToIndianWords(amount: number): string {
  const safe = Math.max(0, Math.round((Number(amount) || 0) * 100) / 100);
  const rupees = Math.floor(safe);
  const paise = Math.round((safe - rupees) * 100);

  const ones = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
    "Seventeen", "Eighteen", "Nineteen",
  ];
  const tens = [
    "", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety",
  ];

  const twoDigits = (n: number): string => {
    if (n === 0) return "";
    if (n < 20) return ones[n];
    return `${tens[Math.floor(n / 10)]}${n % 10 ? " " + ones[n % 10] : ""}`.trim();
  };

  const threeDigits = (n: number): string => {
    if (n === 0) return "";
    const h = Math.floor(n / 100);
    const rem = n % 100;
    return `${h ? ones[h] + " Hundred" : ""}${h && rem ? " " : ""}${twoDigits(rem)}`.trim();
  };

  const convertInt = (n: number): string => {
    if (n === 0) return "Zero";
    const crore = Math.floor(n / 10000000);
    const lakh = Math.floor((n % 10000000) / 100000);
    const thousand = Math.floor((n % 100000) / 1000);
    const rest = n % 1000;
    const parts: string[] = [];
    if (crore) parts.push(`${convertInt(crore)} Crore`);
    if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
    if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
    if (rest) parts.push(threeDigits(rest));
    return parts.join(" ").trim();
  };

  const rupeeWords = `${convertInt(rupees)} ${rupees === 1 ? "Rupee" : "Rupees"}`;
  if (paise > 0) {
    return `${rupeeWords} and ${twoDigits(paise)} Paise Only`;
  }
  return `${rupeeWords} Only`;
}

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
    const roundedUnitPrice = Math.round(unitPriceINR * 100) / 100;
    const gross = Math.round(roundedQty * roundedUnitPrice * 100) / 100;
    const rawItemDiscount = Number(item.discountINR ?? item.discountAmount ?? 0);
    const discountINR = Number.isFinite(rawItemDiscount)
      ? Math.max(0, Math.min(gross, Math.round(rawItemDiscount * 100) / 100))
      : 0;
    const totalINR = Math.round((gross - discountINR) * 100) / 100;
    const itemType =
      item.itemType === "consultation" ||
      item.itemType === "therapy" ||
      item.itemType === "package" ||
      item.itemType === "product" ||
      item.itemType === "custom"
        ? item.itemType
        : undefined;
    const sacHsnCode = typeof item.sacHsnCode === "string" ? item.sacHsnCode.trim().slice(0, 32) : undefined;

    normalized.push({
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `item-${crypto.randomUUID().slice(0, 8)}`,
      description,
      ...(itemType ? { itemType } : {}),
      ...(sacHsnCode ? { sacHsnCode } : {}),
      quantity: roundedQty,
      unitPriceINR: roundedUnitPrice,
      ...(discountINR > 0 ? { discountINR } : {}),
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
  const subtotalAmount = Math.round(items.reduce((sum, item) => sum + item.totalINR, 0) * 100) / 100;
  const discountAmount = Math.max(0, Math.min(subtotalAmount, Math.round((Number(rawDiscount) || 0) * 100) / 100));
  const taxableAmount = Math.max(0, Math.round((subtotalAmount - discountAmount) * 100) / 100);
  const taxRatePercent =
    taxEnabled && Number.isFinite(rawTaxRatePercent) && rawTaxRatePercent > 0 && rawTaxRatePercent <= 100
      ? Math.round(rawTaxRatePercent * 100) / 100
      : 0;
  const taxAmount = taxRatePercent > 0 ? Math.round(((taxableAmount * taxRatePercent) / 100) * 100) / 100 : 0;
  const totalAmount = Math.round((taxableAmount + taxAmount) * 100) / 100;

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
  const trimOpt = (val: unknown, max = 255): string | undefined => {
    if (typeof val !== "string") return undefined;
    const t = val.trim();
    return t ? t.slice(0, max) : undefined;
  };
  const next: BillingSettings = {
    id: "default",
    taxEnabled,
    taxLabel: (typeof input.taxLabel === "string" && input.taxLabel.trim()) ? input.taxLabel.trim().slice(0, 40) : (current.taxLabel || "Tax"),
    taxRatePercent,
    taxRegistrationId: typeof input.taxRegistrationId === "string" ? input.taxRegistrationId.trim().slice(0, 64) : (current.taxRegistrationId || ""),
    documentType:
      input.documentType === "tax_invoice" || input.documentType === "receipt" || input.documentType === "invoice"
        ? input.documentType
        : (current.documentType || "invoice"),
    clinicName: trimOpt(input.clinicName, 120) ?? current.clinicName,
    clinicAddress: trimOpt(input.clinicAddress, 300) ?? current.clinicAddress,
    clinicPhone: trimOpt(input.clinicPhone, 40) ?? current.clinicPhone,
    clinicEmail: trimOpt(input.clinicEmail, 120) ?? current.clinicEmail,
    clinicWebsite: trimOpt(input.clinicWebsite, 120) ?? current.clinicWebsite,
    bankAccountName: trimOpt(input.bankAccountName, 120) ?? (input.bankAccountName === "" ? undefined : current.bankAccountName),
    bankAccountNumber: trimOpt(input.bankAccountNumber, 64) ?? (input.bankAccountNumber === "" ? undefined : current.bankAccountNumber),
    bankName: trimOpt(input.bankName, 120) ?? (input.bankName === "" ? undefined : current.bankName),
    bankIfscCode: trimOpt(input.bankIfscCode, 32) ?? (input.bankIfscCode === "" ? undefined : current.bankIfscCode),
    upiId: trimOpt(input.upiId, 120) ?? (input.upiId === "" ? undefined : current.upiId),
    paymentQrUrl: trimOpt(input.paymentQrUrl, 500) ?? (input.paymentQrUrl === "" ? undefined : current.paymentQrUrl),
    paymentTerms: trimOpt(input.paymentTerms, 500) ?? (input.paymentTerms === "" ? undefined : current.paymentTerms),
    authorizedSignatoryName: trimOpt(input.authorizedSignatoryName, 120) ?? (input.authorizedSignatoryName === "" ? undefined : current.authorizedSignatoryName),
    authorizedSignatureUrl: trimOpt(input.authorizedSignatureUrl, 500) ?? (input.authorizedSignatureUrl === "" ? undefined : current.authorizedSignatureUrl),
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
  practitionerName?: string;
  serviceDate?: string;
  invoiceDate?: string;
  dueDate?: string;
  items: unknown;
  discountAmount?: number;
  applyConfiguredTax?: boolean;
  notes?: string;
  finalize?: boolean;
  initialPayment?: {
    amountINR?: number;
    paymentMethod?: string;
    paymentDate?: string;
    transactionReference?: string;
    notes?: string;
  };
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
  const dueDate =
    typeof input.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate.trim())
      ? input.dueDate.trim()
      : undefined;
  const isFinalized = Boolean(input.finalize);

  let paidAmount = 0;
  let pendingAmount = totals.totalAmount;
  let paymentStatus: "unpaid" | "partial" | "paid" = "unpaid";
  let status: "draft" | "issued" | "paid" = isFinalized ? "issued" : "draft";
  let paymentMethod: string | undefined;
  let paidAt: string | undefined;
  let paidByStaff: string | undefined;
  const paymentHistory: NonNullable<InvoiceRecord["paymentHistory"]> = [];

  const rawInitialAmount = Number(input.initialPayment?.amountINR || 0);
  if (isFinalized && rawInitialAmount > 0) {
    const roundedInitial = Math.round(rawInitialAmount * 100) / 100;
    if (roundedInitial > totals.totalAmount) {
      throw new Error("Initial payment amount cannot exceed the invoice total.");
    }
    const method = (input.initialPayment?.paymentMethod || "cash").trim();
    const allowedMethods = new Set(["cash", "upi", "card", "bank_transfer", "offline", "razorpay"]);
    if (!allowedMethods.has(method)) {
      throw new Error("Invalid payment method.");
    }
    const pDate =
      typeof input.initialPayment?.paymentDate === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(input.initialPayment.paymentDate.trim())
        ? input.initialPayment.paymentDate.trim()
        : invoiceDate;

    paidAmount = roundedInitial;
    pendingAmount = Math.max(0, Math.round((totals.totalAmount - paidAmount) * 100) / 100);
    paymentStatus = pendingAmount <= 0 ? "paid" : "partial";
    if (paymentStatus === "paid") {
      status = "paid";
    }
    paymentMethod = method;
    paidAt = now;
    paidByStaff = staff.fullName;
    paymentHistory.push({
      id: `pay-${crypto.randomUUID().slice(0, 12)}`,
      invoiceId: "",
      amountINR: paidAmount,
      paymentMethod: method,
      paymentDate: pDate,
      transactionReference: input.initialPayment?.transactionReference?.trim() || undefined,
      notes: input.initialPayment?.notes?.trim() || undefined,
      recordedByStaffId: staff.userId,
      recordedByStaffName: staff.fullName,
      createdAt: now,
    });
  }

  const draftInitialPayment =
    !isFinalized && rawInitialAmount > 0
      ? {
          amountINR: Math.round(rawInitialAmount * 100) / 100,
          paymentMethod: (input.initialPayment?.paymentMethod || "upi").trim(),
          paymentDate:
            typeof input.initialPayment?.paymentDate === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(input.initialPayment.paymentDate.trim())
              ? input.initialPayment.paymentDate.trim()
              : invoiceDate,
          transactionReference: input.initialPayment?.transactionReference?.trim() || undefined,
          notes: input.initialPayment?.notes?.trim() || undefined,
        }
      : undefined;

  const invId = `inv-${crypto.randomUUID().slice(0, 12)}`;
  for (const p of paymentHistory) {
    p.invoiceId = invId;
  }

  const record: InvoiceRecord = {
    id: invId,
    invoiceNumber,
    clientContactId: input.clientContactId?.trim() || undefined,
    customerName,
    customerEmail: input.customerEmail?.trim() || undefined,
    customerPhone: input.customerPhone?.trim() || undefined,
    customerAddress: input.customerAddress?.trim() || undefined,
    practitionerName: input.practitionerName?.trim() || undefined,
    serviceDate: input.serviceDate?.trim() || undefined,
    invoiceDate,
    dueDate,
    items,
    subtotalAmount: totals.subtotalAmount,
    discountAmount: totals.discountAmount,
    taxLabel: applyTax ? billingSettings.taxLabel : undefined,
    taxRatePercent: totals.taxRatePercent,
    taxAmount: totals.taxAmount,
    totalAmount: totals.totalAmount,
    paidAmount,
    pendingAmount,
    currency: "INR",
    status,
    paymentStatus,
    paymentMethod,
    paidAt,
    paidByStaff,
    paymentHistory,
    draftInitialPayment,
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
  const invoiceDate =
    typeof input.invoiceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.invoiceDate.trim())
      ? input.invoiceDate.trim()
      : existing.invoiceDate || now.slice(0, 10);
  const dueDate =
    typeof input.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate.trim())
      ? input.dueDate.trim()
      : input.dueDate === ""
        ? undefined
        : existing.dueDate;

  const candidateInitial = input.initialPayment ?? existing.draftInitialPayment;
  const rawInitialAmount = Number(candidateInitial?.amountINR || 0);
  let paidAmount = 0;
  let pendingAmount = totals.totalAmount;
  let paymentStatus: "unpaid" | "partial" | "paid" = "unpaid";
  let status: "draft" | "issued" | "paid" = isFinalized ? "issued" : "draft";
  let paymentMethod: string | undefined;
  let paidAt: string | undefined;
  let paidByStaff: string | undefined;
  const paymentHistory: NonNullable<InvoiceRecord["paymentHistory"]> = [];

  if (isFinalized && rawInitialAmount > 0) {
    const roundedInitial = Math.round(rawInitialAmount * 100) / 100;
    if (roundedInitial > totals.totalAmount) {
      throw new Error("Initial payment amount cannot exceed the invoice total.");
    }
    const method = (candidateInitial?.paymentMethod || "upi").trim();
    const allowedMethods = new Set(["cash", "upi", "card", "bank_transfer", "offline", "razorpay"]);
    if (!allowedMethods.has(method)) {
      throw new Error("Invalid payment method.");
    }
    const pDate =
      typeof candidateInitial?.paymentDate === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(candidateInitial.paymentDate.trim())
        ? candidateInitial.paymentDate.trim()
        : invoiceDate;

    paidAmount = roundedInitial;
    pendingAmount = Math.max(0, Math.round((totals.totalAmount - paidAmount) * 100) / 100);
    paymentStatus = pendingAmount <= 0 ? "paid" : "partial";
    if (paymentStatus === "paid") status = "paid";
    paymentMethod = method;
    paidAt = now;
    paidByStaff = staff.fullName;
    paymentHistory.push({
      id: `pay-${crypto.randomUUID().slice(0, 12)}`,
      invoiceId: existing.id,
      amountINR: paidAmount,
      paymentMethod: method,
      paymentDate: pDate,
      transactionReference: candidateInitial?.transactionReference?.trim() || undefined,
      notes: candidateInitial?.notes?.trim() || undefined,
      recordedByStaffId: staff.userId,
      recordedByStaffName: staff.fullName,
      createdAt: now,
    });
  }

  const draftInitialPayment =
    !isFinalized && rawInitialAmount > 0
      ? {
          amountINR: Math.round(rawInitialAmount * 100) / 100,
          paymentMethod: (candidateInitial?.paymentMethod || "upi").trim(),
          paymentDate:
            typeof candidateInitial?.paymentDate === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(candidateInitial.paymentDate.trim())
              ? candidateInitial.paymentDate.trim()
              : invoiceDate,
          transactionReference: candidateInitial?.transactionReference?.trim() || undefined,
          notes: candidateInitial?.notes?.trim() || undefined,
        }
      : undefined;

  const updated: InvoiceRecord = {
    ...existing,
    clientContactId: input.clientContactId?.trim() || existing.clientContactId,
    customerName,
    customerEmail: input.customerEmail?.trim() || undefined,
    customerPhone: input.customerPhone?.trim() || undefined,
    customerAddress: input.customerAddress?.trim() || existing.customerAddress,
    practitionerName: input.practitionerName?.trim() || existing.practitionerName,
    serviceDate: input.serviceDate?.trim() || existing.serviceDate,
    invoiceDate,
    dueDate,
    items,
    subtotalAmount: totals.subtotalAmount,
    discountAmount: totals.discountAmount,
    taxLabel: applyTax ? billingSettings.taxLabel : undefined,
    taxRatePercent: totals.taxRatePercent,
    taxAmount: totals.taxAmount,
    totalAmount: totals.totalAmount,
    paidAmount,
    pendingAmount,
    status,
    paymentStatus,
    paymentMethod,
    paidAt,
    paidByStaff,
    paymentHistory,
    draftInitialPayment,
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
  const draftInit = existing.draftInitialPayment;
  const rawInitial = Number(draftInit?.amountINR || 0);
  let paidAmount = existing.paidAmount ?? 0;
  let pendingAmount = existing.pendingAmount ?? Math.max(0, existing.totalAmount - paidAmount);
  let paymentStatus: InvoiceRecord["paymentStatus"] = existing.paymentStatus || "unpaid";
  let status: InvoiceRecord["status"] = "issued";
  let paymentMethod = existing.paymentMethod;
  let paidAt = existing.paidAt;
  let paidByStaff = existing.paidByStaff;
  const paymentHistory = Array.isArray(existing.paymentHistory) ? [...existing.paymentHistory] : [];

  if (rawInitial > 0 && paymentHistory.length === 0) {
    const roundedInitial = Math.min(existing.totalAmount, Math.round(rawInitial * 100) / 100);
    const method = (draftInit?.paymentMethod || "upi").trim();
    paidAmount = roundedInitial;
    pendingAmount = Math.max(0, Math.round((existing.totalAmount - paidAmount) * 100) / 100);
    paymentStatus = pendingAmount <= 0 ? "paid" : "partial";
    if (paymentStatus === "paid") status = "paid";
    paymentMethod = method;
    paidAt = now;
    paidByStaff = staff.fullName;
    paymentHistory.push({
      id: `pay-${crypto.randomUUID().slice(0, 12)}`,
      invoiceId: existing.id,
      amountINR: paidAmount,
      paymentMethod: method,
      paymentDate: draftInit?.paymentDate || existing.invoiceDate || now.slice(0, 10),
      transactionReference: draftInit?.transactionReference || undefined,
      notes: draftInit?.notes || undefined,
      recordedByStaffId: staff.userId,
      recordedByStaffName: staff.fullName,
      createdAt: now,
    });
  }

  const updated: InvoiceRecord = {
    ...existing,
    status,
    paymentStatus,
    paidAmount,
    pendingAmount,
    paymentMethod,
    paidAt,
    paidByStaff,
    paymentHistory,
    draftInitialPayment: undefined,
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

export interface RecordInvoicePaymentInput {
  paymentMethod: string;
  amountINR?: number;
  paymentDate?: string;
  transactionReference?: string;
  notes?: string;
}

export async function recordEffectiveInvoicePayment(
  id: string,
  paymentInput: string | RecordInvoicePaymentInput,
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

  const normalizedInput: RecordInvoicePaymentInput =
    typeof paymentInput === "string" ? { paymentMethod: paymentInput } : paymentInput;

  const method = (normalizedInput.paymentMethod || "").trim();
  const allowedMethods = new Set(["cash", "upi", "card", "bank_transfer", "offline", "razorpay"]);
  if (!allowedMethods.has(method)) {
    throw new Error("Invalid payment method.");
  }

  const currentPaid = Math.round((existing.paidAmount ?? 0) * 100) / 100;
  const currentPending = Math.max(
    0,
    Math.round(((existing.pendingAmount ?? (existing.totalAmount - currentPaid))) * 100) / 100
  );
  if (currentPending <= 0) {
    throw new Error("INVOICE_ALREADY_PAID: Payment has already been recorded for this invoice.");
  }

  const requestedAmount =
    normalizedInput.amountINR !== undefined && normalizedInput.amountINR !== null
      ? Math.round(Number(normalizedInput.amountINR) * 100) / 100
      : currentPending;

  if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
    throw new Error("Payment amount must be greater than zero.");
  }
  if (requestedAmount > currentPending) {
    throw new Error(`Payment amount (₹${requestedAmount}) cannot exceed pending balance (₹${currentPending}).`);
  }

  const txRef = normalizedInput.transactionReference?.trim() || undefined;
  const existingHistory = Array.isArray(existing.paymentHistory) ? [...existing.paymentHistory] : [];
  if (txRef && existingHistory.some((p) => p.transactionReference?.toLowerCase() === txRef.toLowerCase())) {
    throw new Error(`DUPLICATE_PAYMENT: Transaction reference "${txRef}" is already recorded on this invoice.`);
  }

  const now = new Date().toISOString();
  const paymentDate =
    typeof normalizedInput.paymentDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(normalizedInput.paymentDate.trim())
      ? normalizedInput.paymentDate.trim()
      : now.slice(0, 10);

  const newPaidAmount = Math.round((currentPaid + requestedAmount) * 100) / 100;
  const newPendingAmount = Math.max(0, Math.round((existing.totalAmount - newPaidAmount) * 100) / 100);
  const isFullyPaid = newPendingAmount <= 0;

  existingHistory.push({
    id: `pay-${crypto.randomUUID().slice(0, 12)}`,
    invoiceId: existing.id,
    amountINR: requestedAmount,
    paymentMethod: method,
    paymentDate,
    transactionReference: txRef,
    notes: normalizedInput.notes?.trim() || undefined,
    recordedByStaffId: staff.userId,
    recordedByStaffName: staff.fullName,
    createdAt: now,
  });

  const updated: InvoiceRecord = {
    ...existing,
    status: isFullyPaid ? "paid" : "issued",
    paymentStatus: isFullyPaid ? "paid" : "partial",
    paidAmount: newPaidAmount,
    pendingAmount: newPendingAmount,
    paymentMethod: method,
    paidAt: isFullyPaid ? now : existing.paidAt,
    paidByStaff: staff.fullName,
    paymentHistory: existingHistory,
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
    details: {
      message: `Recorded ${method.toUpperCase()} payment of ₹${requestedAmount} for invoice ${updated.invoiceNumber} (Paid: ₹${newPaidAmount}, Pending: ₹${newPendingAmount})`,
    },
  });

  return updated;
}

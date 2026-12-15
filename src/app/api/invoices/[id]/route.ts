import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import { isMySQLConfigured } from "@/lib/server/mysql";
import * as db from "@/lib/server/mysql-db";
import { getAllBookings } from "@/lib/server/cms";
import { getEffectiveBillingSettings, getEffectiveInvoiceByIdOrNumber, numberToIndianWords } from "@/lib/server/invoices";
import type { Booking, InvoiceLineItem, InvoiceRecord } from "@/lib/types";

function escapeHtml(value: string | number | undefined | null): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatINR(amount: number): string {
  return `₹${(Number(amount) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const url = new URL(request.url);
  const wantsJson =
    url.searchParams.get("format") === "json" ||
    request.headers.get("accept")?.includes("application/json");

  const invoice: InvoiceRecord | null = await getEffectiveInvoiceByIdOrNumber(id);
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  let booking: Booking | null = null;
  if (invoice.bookingId) {
    if (isMySQLConfigured()) {
      const all = await db.dbGetAllBookings();
      booking = all.find((b) => b.id === invoice.bookingId) || null;
    } else {
      booking = getAllBookings().find((b) => b.id === invoice.bookingId) || null;
    }
  } else {
    // Standalone manual invoices contain sensitive customer/financial details and require staff auth
    const session = await getCurrentStaffSession();
    if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const billingSettings = await getEffectiveBillingSettings();
  const isPaid =
    invoice.paymentStatus === "paid" ||
    invoice.status === "paid" ||
    (booking ? booking.paymentStatus === "paid" : false);
  const isDraft = invoice.status === "draft";

  if (wantsJson) {
    return NextResponse.json({
      invoice,
      booking: booking
        ? {
            bookingReference: booking.bookingReference,
            offeringTitle: booking.offeringTitle,
            therapistName: booking.therapistName,
            date: booking.date,
            timeSlot: booking.timeSlot,
            clientName: booking.clientName,
            clientEmail: booking.clientEmail,
            paymentStatus: booking.paymentStatus,
            paymentMethod: booking.paymentMethod,
          }
        : null,
    });
  }

  const customerName = invoice.customerName || booking?.clientName || "Client";
  const customerEmail = invoice.customerEmail || booking?.clientEmail || "";
  const customerPhone = invoice.customerPhone || booking?.clientPhone || "";

  const items: InvoiceLineItem[] =
    invoice.items && invoice.items.length > 0
      ? invoice.items
      : booking
        ? [
            {
              id: `item-${booking.id}`,
              description: `${booking.offeringTitle} (${booking.date} at ${booking.timeSlot} IST)`,
              quantity: booking.seatsBooked || 1,
              unitPriceINR: Math.round(
                (invoice.totalAmount || booking.totalAmount || 0) /
                  Math.max(1, booking.seatsBooked || 1)
              ),
              totalINR: Math.round(invoice.totalAmount || booking.totalAmount || 0),
            },
          ]
        : [
            {
              id: "item-1",
              description: "Vision Care Consultation / Service",
              quantity: 1,
              unitPriceINR: Math.round(invoice.totalAmount || 0),
              totalINR: Math.round(invoice.totalAmount || 0),
            },
          ];

  const subtotalAmount =
    typeof invoice.subtotalAmount === "number"
      ? invoice.subtotalAmount
      : items.reduce((sum, item) => sum + item.totalINR, 0);
  const discountAmount = invoice.discountAmount || 0;
  const taxAmount = invoice.taxAmount || 0;
  const totalAmount = invoice.totalAmount ?? Math.max(0, subtotalAmount - discountAmount + taxAmount);
  const paidAmount =
    typeof invoice.paidAmount === "number"
      ? invoice.paidAmount
      : isPaid
        ? totalAmount
        : 0;
  const pendingAmount =
    typeof invoice.pendingAmount === "number"
      ? invoice.pendingAmount
      : Math.max(0, Math.round((totalAmount - paidAmount) * 100) / 100);
  const isPartial = !isDraft && paidAmount > 0 && pendingAmount > 0;

  const statusBadge = isDraft
    ? `<span class="badge-draft">Draft — Not Issued</span>`
    : isPaid || pendingAmount <= 0
      ? `<span class="badge-paid">Paid &amp; Verified</span>`
      : isPartial
        ? `<span class="badge-partial">Partially Paid</span>`
        : `<span class="badge-pending">Issued — Payment Pending</span>`;

  const displayDate = invoice.invoiceDate || (invoice.issuedAt || invoice.createdAt).slice(0, 10);
  const hasSacHsn = items.some((it) => Boolean(it.sacHsnCode));
  const hasItemDiscount = items.some((it) => (it.discountINR || 0) > 0);

  const itemRowsHtml = items
    .map(
      (item) => `
        <tr>
          <td>
            <strong>${escapeHtml(item.description)}</strong>
            ${item.itemType ? `<div class="item-type">${escapeHtml(item.itemType)}</div>` : ""}
          </td>
          ${hasSacHsn ? `<td class="text-right">${escapeHtml(item.sacHsnCode || "—")}</td>` : ""}
          <td class="text-right">${escapeHtml(item.quantity)}</td>
          <td class="text-right">${escapeHtml(formatINR(item.unitPriceINR))}</td>
          ${hasItemDiscount ? `<td class="text-right">${item.discountINR ? escapeHtml(formatINR(item.discountINR)) : "—"}</td>` : ""}
          <td class="text-right"><strong>${escapeHtml(formatINR(item.totalINR))}</strong></td>
        </tr>`
    )
    .join("");

  const paymentHistory = Array.isArray(invoice.paymentHistory) ? invoice.paymentHistory : [];
  const paymentHistoryHtml =
    paymentHistory.length > 0
      ? `
      <div class="section-block">
        <h3>Payment History</h3>
        <table class="history-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Method</th>
              <th>Reference</th>
              <th class="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${paymentHistory
              .map(
                (p) => `
              <tr>
                <td>${escapeHtml(p.paymentDate)}</td>
                <td>${escapeHtml(p.paymentMethod.toUpperCase())}</td>
                <td>${escapeHtml(p.transactionReference || "—")}</td>
                <td class="text-right">${escapeHtml(formatINR(p.amountINR))}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`
      : "";

  const hasBankDetails = Boolean(
    billingSettings.bankAccountName ||
      billingSettings.bankAccountNumber ||
      billingSettings.bankName ||
      billingSettings.bankIfscCode ||
      billingSettings.upiId ||
      billingSettings.paymentQrUrl
  );
  const showPaymentInstructions = pendingAmount > 0 && (hasBankDetails || billingSettings.paymentTerms);

  const clinicName = billingSettings.clinicName || "Auro Perfect Vision (APV)";
  const clinicAddress =
    billingSettings.clinicAddress ||
    "Tresor Nursing Home, 9, St Louis Street, White Town, Puducherry – 605001, India";
  const clinicPhone = billingSettings.clinicPhone || "+91 94897 63451";
  const clinicEmail = billingSettings.clinicEmail || "auroperfectvision@gmail.com";
  const clinicWebsite = billingSettings.clinicWebsite || "auroperfectvision.com";
  const docTitle =
    billingSettings.documentType === "tax_invoice" || (invoice.taxAmount && invoice.taxAmount > 0 && billingSettings.taxRegistrationId)
      ? "TAX INVOICE"
      : billingSettings.documentType === "receipt"
        ? "PAYMENT RECEIPT"
        : "INVOICE";
  const amountInWords = numberToIndianWords(totalAmount);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Invoice ${escapeHtml(invoice.invoiceNumber)} — Auro Perfect Vision</title>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    @page { size: A4; margin: 14mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Georgia, serif; color: #2C2621; margin: 0; padding: 32px 20px; background: #FDFCFA; line-height: 1.5; }
    .invoice-card { max-width: 780px; margin: 0 auto; background: #FFFFFF; border: 1px solid #EBE5DC; border-radius: 16px; padding: 36px; box-shadow: 0 4px 20px rgba(0,0,0,0.04); }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #FAF8F5; padding-bottom: 24px; margin-bottom: 24px; gap: 16px; }
    .logo-title h1 { font-family: Georgia, serif; font-size: 22px; color: #3B1E4A; margin: 0 0 4px 0; }
    .logo-title p { margin: 0; font-size: 12px; color: #7B7268; }
    .badge-paid { background: #ECFDF5; color: #047857; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 9999px; border: 1px solid #A7F3D0; text-transform: uppercase; display: inline-block; }
    .badge-pending { background: #FFFBEB; color: #B45309; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 9999px; border: 1px solid #FDE68A; text-transform: uppercase; display: inline-block; }
    .badge-draft { background: #F3F4F6; color: #4B5563; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 9999px; border: 1px solid #D1D5DB; text-transform: uppercase; display: inline-block; }
    .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; font-size: 13px; margin-bottom: 30px; }
    .meta-box h3 { font-size: 11px; text-transform: uppercase; color: #8F6B2A; margin: 0 0 8px 0; letter-spacing: 0.05em; }
    .meta-box p { margin: 2px 0; color: #4B453E; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 13px; }
    th { text-align: left; padding: 10px; background: #FAF8F5; color: #7B7268; font-size: 11px; text-transform: uppercase; border-bottom: 1px solid #EBE5DC; }
    td { padding: 12px 10px; border-bottom: 1px solid #F3EFEA; }
    .text-right { text-align: right; }
    .item-type { font-size: 10px; text-transform: uppercase; color: #7B7268; margin-top: 2px; letter-spacing: 0.04em; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; }
    .badge-partial { background: #EFF6FF; color: #1D4ED8; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 9999px; border: 1px solid #BFDBFE; text-transform: uppercase; display: inline-block; }
    .logo-wrap { display: flex; align-items: flex-start; gap: 14px; }
    .logo-img { width: 48px; height: 48px; object-fit: contain; flex-shrink: 0; }
    .summary-grid { display: flex; justify-content: flex-end; margin-bottom: 24px; }
    .summary-box { width: 320px; border: 1px solid #EBE5DC; border-radius: 12px; padding: 14px 16px; background: #FAF8F5; font-size: 13px; }
    .summary-line { display: flex; justify-content: space-between; padding: 4px 0; color: #5C5349; }
    .summary-total { display: flex; justify-content: space-between; padding: 8px 0 4px 0; margin-top: 6px; border-top: 2px solid #EBE5DC; font-weight: 700; font-size: 15px; color: #3B1E4A; }
    .summary-balance { display: flex; justify-content: space-between; padding: 6px 10px; margin-top: 8px; border-radius: 8px; background: #FFF7ED; border: 1px solid #FED7AA; font-weight: 700; color: #C2410C; }
    .words-box { font-size: 11px; color: #5C5349; margin-bottom: 20px; padding: 8px 12px; background: #FAF8F5; border-left: 3px solid #3B1E4A; border-radius: 4px; }
    .section-block { margin-bottom: 22px; }
    .section-block h3 { font-size: 11px; text-transform: uppercase; color: #8F6B2A; margin: 0 0 8px 0; letter-spacing: 0.05em; }
    .history-table th, .history-table td { padding: 8px 10px; font-size: 12px; }
    .bottom-grid { display: grid; grid-template-columns: 1fr auto; gap: 24px; align-items: end; margin-bottom: 20px; }
    .pay-instructions { background: #FAF8F5; border: 1px solid #EBE5DC; border-radius: 10px; padding: 12px 16px; font-size: 12px; color: #4B453E; }
    .pay-instructions p { margin: 3px 0; }
    .qr-img { width: 88px; height: 88px; object-fit: contain; border: 1px solid #EBE5DC; border-radius: 8px; background: #FFF; padding: 4px; margin-top: 8px; }
    .sig-box { text-align: right; font-size: 12px; color: #4B453E; }
    .sig-img { max-height: 52px; max-width: 160px; object-fit: contain; display: block; margin-left: auto; margin-bottom: 4px; }
    .notes-box { background: #FAF8F5; border: 1px solid #EBE5DC; border-radius: 10px; padding: 12px 16px; font-size: 12px; color: #5C5349; margin-bottom: 20px; }
    .footer { text-align: center; font-size: 11px; color: #9E968D; border-top: 1px solid #EBE5DC; padding-top: 16px; }
    .print-btn { display: inline-block; background: #3B1E4A; color: #FFFFFF; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-size: 12px; font-weight: 600; cursor: pointer; border: none; margin-bottom: 20px; }
    .print-bar { max-width: 780px; margin: 0 auto 16px auto; display: flex; justify-content: flex-end; }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .invoice-card { border: none; box-shadow: none; padding: 0; max-width: 100%; }
      .print-bar { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="print-bar">
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <div class="invoice-card">
    <div class="header">
      <div class="logo-wrap">
        <img src="/icon.png" alt="${escapeHtml(clinicName)}" class="logo-img" />
        <div class="logo-title">
          <h1>${escapeHtml(clinicName)}</h1>
          <p>${escapeHtml(clinicAddress)}</p>
          <p style="margin-top: 2px; font-size: 11px; color: #7B7268;">Phone: ${escapeHtml(clinicPhone)} • Email: ${escapeHtml(clinicEmail)} • ${escapeHtml(clinicWebsite)}</p>
          ${billingSettings.taxRegistrationId ? `<p style="margin-top: 2px; font-size: 11px; color: #7B7268;">GSTIN / Tax ID: ${escapeHtml(billingSettings.taxRegistrationId)}</p>` : ""}
        </div>
      </div>
      <div style="text-align: right; flex-shrink: 0;">
        <div style="font-size: 18px; font-weight: 800; color: #3B1E4A; letter-spacing: 0.06em; margin-bottom: 6px;">${escapeHtml(docTitle)}</div>
        ${statusBadge}
        <p style="font-family: monospace; font-size: 13px; font-weight: bold; margin: 8px 0 2px 0;">${escapeHtml(invoice.invoiceNumber)}</p>
        <p style="font-size: 11px; color: #7B7268; margin: 0;">Issue Date: ${escapeHtml(displayDate)}</p>
        ${invoice.dueDate ? `<p style="font-size: 11px; color: #7B7268; margin: 2px 0 0 0;">Due Date: ${escapeHtml(invoice.dueDate)}</p>` : ""}
      </div>
    </div>

    <div class="meta-grid">
      <div class="meta-box">
        <h3>Billed To</h3>
        <p><strong>${escapeHtml(customerName)}</strong></p>
        ${invoice.clientContactId ? `<p style="font-size: 11px; color: #7B7268;">Patient ID: ${escapeHtml(invoice.clientContactId)}</p>` : ""}
        ${customerPhone ? `<p>${escapeHtml(customerPhone)}</p>` : ""}
        ${customerEmail ? `<p>${escapeHtml(customerEmail)}</p>` : ""}
        ${invoice.customerAddress ? `<p>${escapeHtml(invoice.customerAddress)}</p>` : ""}
      </div>
      <div class="meta-box">
        <h3>Invoice Details</h3>
        ${booking ? `<p><strong>Booking Ref:</strong> ${escapeHtml(booking.bookingReference)}</p><p><strong>Appointment:</strong> ${escapeHtml(booking.date)} at ${escapeHtml(booking.timeSlot)} IST</p><p><strong>Practitioner:</strong> ${escapeHtml(booking.therapistName)}</p>` : `
          ${invoice.practitionerName ? `<p><strong>Practitioner:</strong> ${escapeHtml(invoice.practitionerName)}</p>` : ""}
          ${invoice.serviceDate ? `<p><strong>Service Date:</strong> ${escapeHtml(invoice.serviceDate)}</p>` : ""}
          <p><strong>Currency:</strong> INR (₹)</p>
          ${invoice.paymentMethod ? `<p><strong>Latest Method:</strong> ${escapeHtml(invoice.paymentMethod.toUpperCase())}</p>` : ""}
        `}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Description</th>
          ${hasSacHsn ? `<th class="text-right">SAC/HSN</th>` : ""}
          <th class="text-right">Qty</th>
          <th class="text-right">Unit Price</th>
          ${hasItemDiscount ? `<th class="text-right">Discount</th>` : ""}
          <th class="text-right">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${itemRowsHtml}
      </tbody>
    </table>

    <div class="summary-grid">
      <div class="summary-box">
        <div class="summary-line"><span>Subtotal</span><span>${escapeHtml(formatINR(subtotalAmount))}</span></div>
        ${discountAmount > 0 ? `<div class="summary-line"><span>Discount</span><span>-${escapeHtml(formatINR(discountAmount))}</span></div>` : ""}
        ${taxAmount > 0 ? `<div class="summary-line"><span>${escapeHtml(invoice.taxLabel || "Tax")} (${escapeHtml(invoice.taxRatePercent || 0)}%)</span><span>${escapeHtml(formatINR(taxAmount))}</span></div>` : ""}
        <div class="summary-total"><span>Grand Total</span><span>${escapeHtml(formatINR(totalAmount))}</span></div>
        <div class="summary-line" style="margin-top: 4px;"><span>Paid Amount</span><span>${escapeHtml(formatINR(paidAmount))}</span></div>
        ${pendingAmount > 0 ? `<div class="summary-balance"><span>Balance Due</span><span>${escapeHtml(formatINR(pendingAmount))}</span></div>` : `<div class="summary-line" style="color: #047857; font-weight: 700;"><span>Balance Due</span><span>₹0.00</span></div>`}
      </div>
    </div>

    <div class="words-box">
      <strong>Amount in Words:</strong> ${escapeHtml(amountInWords)}
    </div>

    ${paymentHistoryHtml}

    ${invoice.notes ? `<div class="notes-box"><strong>Notes:</strong> ${escapeHtml(invoice.notes)}</div>` : ""}

    ${
      showPaymentInstructions || billingSettings.authorizedSignatoryName
        ? `<div class="bottom-grid">
            <div>
              ${
                showPaymentInstructions
                  ? `<div class="pay-instructions">
                      <strong style="display: block; margin-bottom: 4px; color: #3B1E4A;">Payment Instructions</strong>
                      ${billingSettings.bankName ? `<p><strong>Bank:</strong> ${escapeHtml(billingSettings.bankName)}</p>` : ""}
                      ${billingSettings.bankAccountName ? `<p><strong>Account Name:</strong> ${escapeHtml(billingSettings.bankAccountName)}</p>` : ""}
                      ${billingSettings.bankAccountNumber ? `<p><strong>Account No:</strong> ${escapeHtml(billingSettings.bankAccountNumber)}</p>` : ""}
                      ${billingSettings.bankIfscCode ? `<p><strong>IFSC:</strong> ${escapeHtml(billingSettings.bankIfscCode)}</p>` : ""}
                      ${billingSettings.upiId ? `<p><strong>UPI ID:</strong> ${escapeHtml(billingSettings.upiId)}</p>` : ""}
                      ${billingSettings.paymentTerms ? `<p style="margin-top: 6px; color: #7B7268;">${escapeHtml(billingSettings.paymentTerms)}</p>` : ""}
                      ${billingSettings.paymentQrUrl ? `<img src="${escapeHtml(billingSettings.paymentQrUrl)}" alt="Payment QR" class="qr-img" />` : ""}
                    </div>`
                  : ""
              }
            </div>
            ${
              billingSettings.authorizedSignatoryName
                ? `<div class="sig-box">
                    ${billingSettings.authorizedSignatureUrl ? `<img src="${escapeHtml(billingSettings.authorizedSignatureUrl)}" alt="Authorized Signature" class="sig-img" />` : `<div style="height: 36px;"></div>`}
                    <div style="border-top: 1px solid #D1C9BE; padding-top: 4px; min-width: 160px;">
                      <strong>${escapeHtml(billingSettings.authorizedSignatoryName)}</strong><br/>
                      <span style="font-size: 10px; color: #7B7268;">Authorized Signatory</span>
                    </div>
                  </div>`
                : ""
            }
          </div>`
        : ""
    }

    <div class="footer">
      <p>Thank you for choosing ${escapeHtml(clinicName)}. For questions, call ${escapeHtml(clinicPhone)} or email ${escapeHtml(clinicEmail)}.</p>
      <p style="font-size: 10px;">${escapeHtml(clinicAddress)}</p>
    </div>
  </div>
</body>
</html>`;

  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
    },
  });
}

import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import { isMySQLConfigured } from "@/lib/server/mysql";
import * as db from "@/lib/server/mysql-db";
import { getAllBookings } from "@/lib/server/cms";
import { getEffectiveBillingSettings, getEffectiveInvoiceByIdOrNumber } from "@/lib/server/invoices";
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
  return `₹${Math.round(amount || 0).toLocaleString("en-IN")}`;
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

  const statusBadge = isDraft
    ? `<span class="badge-draft">Draft — Not Issued</span>`
    : isPaid
      ? `<span class="badge-paid">Paid &amp; Verified</span>`
      : `<span class="badge-pending">Issued — Payment Pending</span>`;

  const displayDate = invoice.invoiceDate || (invoice.issuedAt || invoice.createdAt).slice(0, 10);

  const itemRowsHtml = items
    .map(
      (item) => `
        <tr>
          <td><strong>${escapeHtml(item.description)}</strong></td>
          <td class="text-right">${escapeHtml(item.quantity)}</td>
          <td class="text-right">${escapeHtml(formatINR(item.unitPriceINR))}</td>
          <td class="text-right">${escapeHtml(formatINR(item.totalINR))}</td>
        </tr>`
    )
    .join("");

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
    .summary-row td { padding: 6px 10px; border-bottom: none; color: #6B6258; }
    .total-row td { font-weight: bold; font-size: 15px; color: #3B1E4A; border-top: 2px solid #EBE5DC; border-bottom: none; padding-top: 12px; }
    .notes-box { background: #FAF8F5; border: 1px solid #EBE5DC; border-radius: 10px; padding: 12px 16px; font-size: 12px; color: #5C5349; margin-bottom: 24px; }
    .footer { text-align: center; font-size: 11px; color: #9E968D; border-top: 1px solid #EBE5DC; padding-top: 20px; }
    .print-btn { display: inline-block; background: #3B1E4A; color: #FFFFFF; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-size: 12px; font-weight: 600; cursor: pointer; border: none; margin-bottom: 20px; }
    .print-bar { max-width: 740px; margin: 0 auto 16px auto; display: flex; justify-content: flex-end; }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .invoice-card { border: none; box-shadow: none; padding: 0; }
      .print-bar { display: none; }
    }
  </style>
</head>
<body>
  <div class="print-bar">
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <div class="invoice-card">
    <div class="header">
      <div class="logo-title">
        <h1>Auro Perfect Vision (APV)</h1>
        <p>Centre for Integral Vision Care • Pondicherry</p>
        <p style="margin-top: 4px; font-size: 11px; color: #9E968D;">Tresor Nursing Home, 9, St Louis St, White Town, Puducherry – 605001, India.</p>
        ${billingSettings.taxRegistrationId ? `<p style="margin-top: 2px; font-size: 11px; color: #7B7268;">Tax Registration: ${escapeHtml(billingSettings.taxRegistrationId)}</p>` : ""}
      </div>
      <div style="text-align: right;">
        ${statusBadge}
        <p style="font-family: monospace; font-size: 13px; font-weight: bold; margin: 8px 0 2px 0;">${escapeHtml(invoice.invoiceNumber)}</p>
        <p style="font-size: 11px; color: #7B7268; margin: 0;">Date: ${escapeHtml(displayDate)}</p>
      </div>
    </div>

    <div class="meta-grid">
      <div class="meta-box">
        <h3>Billed To</h3>
        <p><strong>${escapeHtml(customerName)}</strong></p>
        ${customerEmail ? `<p>${escapeHtml(customerEmail)}</p>` : ""}
        ${customerPhone ? `<p>${escapeHtml(customerPhone)}</p>` : ""}
        ${invoice.customerAddress ? `<p>${escapeHtml(invoice.customerAddress)}</p>` : ""}
      </div>
      <div class="meta-box">
        <h3>Invoice Details</h3>
        ${booking ? `<p><strong>Booking Ref:</strong> ${escapeHtml(booking.bookingReference)}</p><p><strong>Appointment:</strong> ${escapeHtml(booking.date)} at ${escapeHtml(booking.timeSlot)} IST</p><p><strong>Practitioner:</strong> ${escapeHtml(booking.therapistName)}</p>` : `<p><strong>Type:</strong> Clinic Invoice (INR)</p><p><strong>Payment Status:</strong> ${isPaid ? "Paid" : "Pending"}</p>${invoice.paymentMethod ? `<p><strong>Method:</strong> ${escapeHtml(invoice.paymentMethod.toUpperCase())}</p>` : ""}`}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Description</th>
          <th class="text-right">Qty</th>
          <th class="text-right">Unit Rate (INR)</th>
          <th class="text-right">Amount (INR)</th>
        </tr>
      </thead>
      <tbody>
        ${itemRowsHtml}
        <tr class="summary-row">
          <td colspan="3" class="text-right">Subtotal:</td>
          <td class="text-right">${escapeHtml(formatINR(subtotalAmount))}</td>
        </tr>
        ${discountAmount > 0 ? `<tr class="summary-row"><td colspan="3" class="text-right">Discount:</td><td class="text-right">-${escapeHtml(formatINR(discountAmount))}</td></tr>` : ""}
        ${taxAmount > 0 ? `<tr class="summary-row"><td colspan="3" class="text-right">${escapeHtml(invoice.taxLabel || "Tax")} (${escapeHtml(invoice.taxRatePercent || 0)}%):</td><td class="text-right">${escapeHtml(formatINR(taxAmount))}</td></tr>` : ""}
        <tr class="total-row">
          <td colspan="3" class="text-right">${isPaid ? "Total Amount Paid:" : "Total Amount Due:"}</td>
          <td class="text-right">${escapeHtml(formatINR(totalAmount))}</td>
        </tr>
      </tbody>
    </table>

    ${invoice.notes ? `<div class="notes-box"><strong>Notes:</strong> ${escapeHtml(invoice.notes)}</div>` : ""}

    <div class="footer">
      <p>Thank you for choosing Auro Perfect Vision (APV). For questions, call +91 94897 63451 or email auroperfectvision@gmail.com.</p>
      <p style="font-size: 10px;">Issued by Auro Perfect Vision (APV), White Town, Puducherry – 605001, India.</p>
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

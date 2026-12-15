import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import { isMySQLConfigured } from "@/lib/server/mysql";
import * as db from "@/lib/server/mysql-db";
import { getAllBookings } from "@/lib/server/cms";
import {
  getEffectiveInvoices,
  getEffectiveInvoiceByIdOrNumber,
  getEffectiveBillingSettings,
  saveEffectiveBillingSettings,
  createEffectiveManualInvoice,
  updateEffectiveDraftInvoice,
  finalizeEffectiveInvoice,
  recordEffectiveInvoicePayment,
} from "@/lib/server/invoices";
import { sendEmail, getEmailReplyTo } from "@/lib/server/email";

export async function GET() {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const [invoices, billingSettings] = await Promise.all([
      getEffectiveInvoices(),
      getEffectiveBillingSettings(),
    ]);

    let clients: Array<{ id: string; fullName: string; email: string; phone?: string }> = [];
    if (isMySQLConfigured()) {
      const dbClients = await db.dbGetAllClients();
      clients = dbClients.map((c) => ({
        id: c.id,
        fullName: c.fullName,
        email: c.email,
        phone: c.phone,
      }));
    } else {
      const seen = new Map<string, { id: string; fullName: string; email: string; phone?: string }>();
      for (const b of getAllBookings()) {
        const emailKey = (b.clientEmail || "").toLowerCase();
        if (emailKey && !seen.has(emailKey)) {
          seen.set(emailKey, {
            id: `cli-${b.id}`,
            fullName: b.clientName,
            email: b.clientEmail,
            phone: b.clientPhone,
          });
        }
      }
      clients = Array.from(seen.values());
    }

    return NextResponse.json({ invoices, billingSettings, clients });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load invoices";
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
    const invoice = await createEffectiveManualInvoice(
      {
        invoiceNumber: body.invoiceNumber,
        clientContactId: body.clientContactId ?? body.clientId,
        customerName: body.customerName,
        customerEmail: body.customerEmail,
        customerPhone: body.customerPhone,
        customerAddress: body.customerAddress,
        practitionerName: body.practitionerName,
        serviceDate: body.serviceDate,
        invoiceDate: body.invoiceDate,
        dueDate: body.dueDate,
        items: body.items,
        discountAmount: body.discountAmount,
        applyConfiguredTax: body.applyConfiguredTax,
        notes: body.notes,
        finalize: Boolean(body.finalize),
        initialPayment: body.initialPayment,
      },
      { userId: session.userId, email: session.email, fullName: session.fullName }
    );
    return NextResponse.json({ success: true, invoice }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create invoice";
    if (message.startsWith("DUPLICATE_INVOICE:")) {
      return NextResponse.json({ error: message.replace("DUPLICATE_INVOICE:", "").trim() }, { status: 409 });
    }
    const status = message.includes("required") || message.includes("must be") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PUT(request: Request) {
  const session = await getCurrentStaffSession();
  if (!session || (session.role !== "admin" && session.role !== "super_admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "update_billing_settings") {
      const billingSettings = await saveEffectiveBillingSettings(
        {
          taxEnabled: body.taxEnabled,
          taxLabel: body.taxLabel,
          taxRatePercent: body.taxRatePercent,
          taxRegistrationId: body.taxRegistrationId,
        },
        { userId: session.userId, email: session.email, fullName: session.fullName }
      );
      return NextResponse.json({ success: true, billingSettings });
    }

    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json({ error: "Invoice ID is required." }, { status: 400 });
    }

    if (action === "update_draft") {
      const invoice = await updateEffectiveDraftInvoice(
        id,
        {
          clientContactId: body.clientContactId ?? body.clientId,
          customerName: body.customerName,
          customerEmail: body.customerEmail,
          customerPhone: body.customerPhone,
          customerAddress: body.customerAddress,
          practitionerName: body.practitionerName,
          serviceDate: body.serviceDate,
          invoiceDate: body.invoiceDate,
          dueDate: body.dueDate,
          items: body.items,
          discountAmount: body.discountAmount,
          applyConfiguredTax: body.applyConfiguredTax,
          notes: body.notes,
          finalize: Boolean(body.finalize),
          initialPayment: body.initialPayment,
        },
        { userId: session.userId, email: session.email, fullName: session.fullName }
      );
      return NextResponse.json({ success: true, invoice });
    }

    if (action === "finalize") {
      const invoice = await finalizeEffectiveInvoice(id, {
        userId: session.userId,
        fullName: session.fullName,
      });
      return NextResponse.json({ success: true, invoice });
    }

    if (action === "record_payment") {
      const invoice = await recordEffectiveInvoicePayment(
        id,
        {
          paymentMethod: body.paymentMethod,
          amountINR: body.amountINR,
          paymentDate: body.paymentDate,
          transactionReference: body.transactionReference,
          notes: body.notes,
        },
        { userId: session.userId, email: session.email, fullName: session.fullName }
      );
      return NextResponse.json({ success: true, invoice });
    }

    if (action === "share_email") {
      const invoice = await getEffectiveInvoiceByIdOrNumber(id);
      if (!invoice) {
        return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
      }
      const recipient =
        (typeof body.recipientEmail === "string" && body.recipientEmail.trim()) ||
        invoice.customerEmail ||
        "";
      if (!recipient || !recipient.includes("@")) {
        return NextResponse.json({ error: "A valid customer email address is required." }, { status: 400 });
      }

      const isPaid = invoice.paymentStatus === "paid" || invoice.status === "paid";
      const totalFormatted = `₹${Math.round(invoice.totalAmount || 0).toLocaleString("en-IN")}`;
      const esc = (v: string) =>
        v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

      const html = `
        <div style="font-family: Arial, sans-serif; color: #2C2621; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #EBE5DC; border-radius: 12px;">
          <h2 style="color: #3B1E4A; margin-top: 0;">Auro Perfect Vision (APV) — Invoice ${esc(invoice.invoiceNumber)}</h2>
          <p>Dear ${esc(invoice.customerName || "Valued Client")},</p>
          <p>Please find your invoice summary from Auro Perfect Vision, Pondicherry:</p>
          <ul>
            <li><strong>Invoice Number:</strong> ${esc(invoice.invoiceNumber)}</li>
            <li><strong>Date:</strong> ${esc(invoice.invoiceDate || invoice.issuedAt.slice(0, 10))}</li>
            <li><strong>Total Amount (INR):</strong> ${esc(totalFormatted)}</li>
            <li><strong>Payment Status:</strong> ${isPaid ? "Paid & Verified" : "Pending"}</li>
          </ul>
          <p style="font-size: 12px; color: #7B7268;">For assistance, call +91 94897 63451 or reply to auroperfectvision@gmail.com.</p>
        </div>
      `;
      const text = `Auro Perfect Vision (APV)\nInvoice: ${invoice.invoiceNumber}\nDate: ${invoice.invoiceDate || invoice.issuedAt.slice(0, 10)}\nTotal: ${totalFormatted}\nPayment Status: ${isPaid ? "Paid" : "Pending"}\nContact: +91 94897 63451 | auroperfectvision@gmail.com`;

      const emailResult = await sendEmail({
        to: recipient,
        subject: `Invoice ${invoice.invoiceNumber} — Auro Perfect Vision`,
        html,
        text,
        replyTo: getEmailReplyTo(),
        templateKey: "admin_manual_invoice_share",
        bookingId: invoice.bookingId || invoice.id,
      });

      return NextResponse.json({ success: emailResult.success, emailResult });
    }

    return NextResponse.json({ error: "Unsupported invoice action." }, { status: 400 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update invoice";
    if (message.startsWith("INVOICE_NOT_FOUND:")) {
      return NextResponse.json({ error: message.replace("INVOICE_NOT_FOUND:", "").trim() }, { status: 404 });
    }
    if (
      message.startsWith("INVOICE_FINALIZED:") ||
      message.startsWith("INVOICE_ALREADY_PAID:") ||
      message.startsWith("INVOICE_DRAFT:")
    ) {
      return NextResponse.json({ error: message.split(":").slice(1).join(":").trim() }, { status: 409 });
    }
    const status = message.includes("required") || message.includes("Invalid") || message.includes("must be") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

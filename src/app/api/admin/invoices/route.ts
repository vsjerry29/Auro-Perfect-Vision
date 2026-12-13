import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/lib/server/auth";
import { isMySQLConfigured } from "@/lib/server/mysql";
import * as db from "@/lib/server/mysql-db";
import { getAllBookings } from "@/lib/server/cms";
import {
  getEffectiveInvoices,
  getEffectiveBillingSettings,
  saveEffectiveBillingSettings,
  createEffectiveManualInvoice,
  updateEffectiveDraftInvoice,
  finalizeEffectiveInvoice,
  recordEffectiveInvoicePayment,
} from "@/lib/server/invoices";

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
        invoiceDate: body.invoiceDate,
        items: body.items,
        discountAmount: body.discountAmount,
        applyConfiguredTax: body.applyConfiguredTax,
        notes: body.notes,
        finalize: Boolean(body.finalize),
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
          invoiceDate: body.invoiceDate,
          items: body.items,
          discountAmount: body.discountAmount,
          applyConfiguredTax: body.applyConfiguredTax,
          notes: body.notes,
          finalize: Boolean(body.finalize),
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
        body.paymentMethod,
        { userId: session.userId, email: session.email, fullName: session.fullName }
      );
      return NextResponse.json({ success: true, invoice });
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

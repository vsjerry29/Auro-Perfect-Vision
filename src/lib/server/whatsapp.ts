import crypto from "crypto";
import { isMySQLConfigured, execute, query } from "./mysql";
import { initMySQLSchema } from "./mysql-schema";
import { isTestMode } from "./storage-engine";

export interface WhatsAppBookingNotificationInput {
  idempotencyKey: string;
  bookingReference: string;
  customerName: string;
  customerPhone: string;
  appointmentType: "General Consultation" | "Service";
  serviceName?: string;
  therapistName?: string;
  requestedDate?: string;
  requestedTime?: string;
  statusLabel: string; // e.g. "Pending Approval", "Pending Request", "Confirmed"
}

export interface WhatsAppDispatchResult {
  success: boolean;
  provider: "meta_cloud_api" | "mock";
  status: "sent" | "mock_logged" | "failed" | "deduplicated";
  messageId?: string;
  error?: string;
}

export interface WhatsAppNotificationLog {
  id: string;
  idempotencyKey: string;
  bookingReference: string;
  recipient: string;
  templateKey: string;
  provider: "meta_cloud_api" | "mock";
  status: "sent" | "mock_logged" | "failed";
  attempts: number;
  messagePreview: string;
  errorMessage?: string;
  payloadSnapshot?: WhatsAppBookingNotificationInput;
  createdAt: string;
  sentAt?: string;
}

const globalWa = globalThis as typeof globalThis & {
  __apvWhatsAppLogs?: WhatsAppNotificationLog[];
  __apvWhatsAppIdempotency?: Set<string>;
};

function getLogsStore(): WhatsAppNotificationLog[] {
  if (!globalWa.__apvWhatsAppLogs) {
    globalWa.__apvWhatsAppLogs = [];
  }
  return globalWa.__apvWhatsAppLogs;
}

function getIdempotencySet(): Set<string> {
  if (!globalWa.__apvWhatsAppIdempotency) {
    globalWa.__apvWhatsAppIdempotency = new Set();
  }
  return globalWa.__apvWhatsAppIdempotency;
}

export function normalizeWhatsAppNumber(raw: string | undefined): string {
  return (raw || "").replace(/[^\d]/g, "");
}

export function isWhatsAppConfigured(): boolean {
  const token = process.env.WHATSAPP_ACCESS_TOKEN || "";
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID || "";
  const recipient = normalizeWhatsAppNumber(process.env.WHATSAPP_CLINIC_RECIPIENT);
  return (
    Boolean(token && !token.includes("placeholder")) &&
    Boolean(phoneId && !phoneId.includes("placeholder")) &&
    Boolean(recipient && recipient.length >= 10)
  );
}

export function getClinicWhatsAppRecipientMasked(): string {
  const digits = normalizeWhatsAppNumber(process.env.WHATSAPP_CLINIC_RECIPIENT);
  if (!digits) return "Not configured";
  if (digits.length <= 4) return "****";
  return `+${digits.slice(0, 2)}******${digits.slice(-4)}`;
}

export function formatClinicWhatsAppMessage(input: WhatsAppBookingNotificationInput): string {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://auroperfectvision.com").replace(/\/$/, "");
  const lines = [
    "NEW APPOINTMENT — AURO PERFECT VISION",
    "",
    `Booking Reference: ${input.bookingReference}`,
    `Patient: ${input.customerName}`,
    `Phone: ${input.customerPhone || "Not provided"}`,
    `Appointment Type: ${input.appointmentType}`,
  ];
  if (input.serviceName) {
    lines.push(`Service: ${input.serviceName}`);
  }
  if (input.therapistName) {
    lines.push(`Doctor/Therapist: ${input.therapistName}`);
  }
  if (input.requestedDate) {
    lines.push(`Requested Date: ${input.requestedDate}`);
  }
  if (input.requestedTime) {
    lines.push(`Requested Time: ${input.requestedTime}`);
  }
  lines.push(`Status: ${input.statusLabel}`);
  lines.push(`Admin Dashboard: ${appUrl}/admin/bookings`);
  return lines.join("\n");
}

async function persistNotificationJob(log: WhatsAppNotificationLog): Promise<void> {
  const logs = getLogsStore();
  const idx = logs.findIndex((l) => l.id === log.id);
  if (idx !== -1) logs[idx] = log;
  else logs.unshift(log);
  if (logs.length > 100) logs.length = 100;

  if (!isMySQLConfigured() || isTestMode()) return;

  try {
    await initMySQLSchema();
    const dbStatus = log.status === "failed" ? "failed" : "sent";
    await execute(
      `INSERT INTO notification_jobs (
        id, booking_id, channel, recipient, template_key, status, attempts, error_message, scheduled_at, sent_at, created_at
      ) VALUES (?, ?, 'whatsapp', ?, ?, ?, ?, ?, NOW(), ${dbStatus === "sent" ? "NOW()" : "NULL"}, NOW())
      ON DUPLICATE KEY UPDATE
        status = VALUES(status),
        attempts = VALUES(attempts),
        error_message = VALUES(error_message),
        sent_at = ${dbStatus === "sent" ? "NOW()" : "NULL"}`,
      [
        log.id,
        log.bookingReference,
        log.recipient,
        log.templateKey,
        dbStatus,
        log.attempts,
        log.errorMessage || null,
      ]
    );
  } catch (err: unknown) {
    console.warn("[WhatsApp MySQL Log Warning]:", err instanceof Error ? err.message : err);
  }
}

export async function sendClinicWhatsAppNotification(
  input: WhatsAppBookingNotificationInput,
  options?: { forceRetry?: boolean; existingJobId?: string; priorAttempts?: number }
): Promise<WhatsAppDispatchResult> {
  const idemSet = getIdempotencySet();
  if (!options?.forceRetry && idemSet.has(input.idempotencyKey)) {
    return {
      success: true,
      provider: isWhatsAppConfigured() && !isTestMode() ? "meta_cloud_api" : "mock",
      status: "deduplicated",
    };
  }

  // Also check MySQL notification_jobs to avoid duplicate delivery across server restarts
  if (!options?.forceRetry && isMySQLConfigured() && !isTestMode()) {
    try {
      await initMySQLSchema();
      const existing = await query<{ id: string; status: string }>(
        "SELECT id, status FROM notification_jobs WHERE channel = 'whatsapp' AND booking_id = ? AND status = 'sent' LIMIT 1",
        [input.bookingReference]
      );
      if (existing.length > 0) {
        idemSet.add(input.idempotencyKey);
        return {
          success: true,
          provider: "meta_cloud_api",
          status: "deduplicated",
        };
      }
    } catch {
      // Proceed cleanly
    }
  }

  const jobId = options?.existingJobId || `wa-${crypto.randomUUID().slice(0, 12)}`;
  const attempts = (options?.priorAttempts || 0) + 1;
  const recipient = normalizeWhatsAppNumber(process.env.WHATSAPP_CLINIC_RECIPIENT) || "mock-clinic-recipient";
  const templateName = (process.env.WHATSAPP_TEMPLATE_NAME || "").trim();
  const templateLang = (process.env.WHATSAPP_TEMPLATE_LANG || "en").trim();
  const messagePreview = formatClinicWhatsAppMessage(input);
  const now = new Date().toISOString();

  // Mock / unconfigured mode — honest logging, never fakes real delivery
  if (!isWhatsAppConfigured() || isTestMode()) {
    idemSet.add(input.idempotencyKey);
    await persistNotificationJob({
      id: jobId,
      idempotencyKey: input.idempotencyKey,
      bookingReference: input.bookingReference,
      recipient,
      templateKey: templateName || "clinic_booking_alert",
      provider: "mock",
      status: "mock_logged",
      attempts,
      messagePreview,
      errorMessage: "Meta WhatsApp Cloud API credentials not configured; logged in mock mode.",
      payloadSnapshot: input,
      createdAt: now,
      sentAt: now,
    });
    return {
      success: true,
      provider: "mock",
      status: "mock_logged",
    };
  }

  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID!;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN!;
  const endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`;

  const bodyPayload = templateName
    ? {
        messaging_product: "whatsapp",
        to: recipient,
        type: "template",
        template: {
          name: templateName,
          language: { code: templateLang },
          components: [
            {
              type: "body",
              parameters: [
                { type: "text", text: input.bookingReference },
                { type: "text", text: input.customerName },
                { type: "text", text: input.customerPhone || "N/A" },
                { type: "text", text: input.serviceName || input.appointmentType },
                { type: "text", text: input.requestedDate || "Flexible" },
                { type: "text", text: input.requestedTime || "Flexible" },
                { type: "text", text: input.statusLabel },
              ],
            },
          ],
        },
      }
    : {
        messaging_product: "whatsapp",
        to: recipient,
        type: "text",
        text: { body: messagePreview },
      };

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(bodyPayload),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const apiErr = data?.error?.message || `Meta WhatsApp API returned HTTP ${response.status}`;
      await persistNotificationJob({
        id: jobId,
        idempotencyKey: input.idempotencyKey,
        bookingReference: input.bookingReference,
        recipient,
        templateKey: templateName || "clinic_booking_alert_text",
        provider: "meta_cloud_api",
        status: "failed",
        attempts,
        messagePreview,
        errorMessage: apiErr,
        payloadSnapshot: input,
        createdAt: now,
      });
      return {
        success: false,
        provider: "meta_cloud_api",
        status: "failed",
        error: apiErr,
      };
    }

    const messageId = data?.messages?.[0]?.id;
    idemSet.add(input.idempotencyKey);
    await persistNotificationJob({
      id: jobId,
      idempotencyKey: input.idempotencyKey,
      bookingReference: input.bookingReference,
      recipient,
      templateKey: templateName || "clinic_booking_alert_text",
      provider: "meta_cloud_api",
      status: "sent",
      attempts,
      messagePreview,
      payloadSnapshot: input,
      createdAt: now,
      sentAt: now,
    });

    return {
      success: true,
      provider: "meta_cloud_api",
      status: "sent",
      messageId,
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Network error sending WhatsApp notification";
    await persistNotificationJob({
      id: jobId,
      idempotencyKey: input.idempotencyKey,
      bookingReference: input.bookingReference,
      recipient,
      templateKey: templateName || "clinic_booking_alert_text",
      provider: "meta_cloud_api",
      status: "failed",
      attempts,
      messagePreview,
      errorMessage: errMsg,
      payloadSnapshot: input,
      createdAt: now,
    });
    return {
      success: false,
      provider: "meta_cloud_api",
      status: "failed",
      error: errMsg,
    };
  }
}

export async function retryWhatsAppNotification(jobId: string): Promise<WhatsAppDispatchResult> {
  const logs = getLogsStore();
  const job = logs.find((l) => l.id === jobId);
  if (!job || !job.payloadSnapshot) {
    throw new Error("WhatsApp notification job not found or missing payload snapshot.");
  }
  return await sendClinicWhatsAppNotification(job.payloadSnapshot, {
    forceRetry: true,
    existingJobId: job.id,
    priorAttempts: job.attempts,
  });
}

export async function getWhatsAppStatusAndLogs(): Promise<{
  configured: boolean;
  provider: "meta_cloud_api" | "mock";
  clinicRecipientMasked: string;
  templateConfigured: boolean;
  logs: WhatsAppNotificationLog[];
}> {
  const configured = isWhatsAppConfigured();
  const memoryLogs = getLogsStore();

  let dbLogs: WhatsAppNotificationLog[] = [];
  if (isMySQLConfigured() && !isTestMode()) {
    try {
      await initMySQLSchema();
      const rows = await query<any>(
        "SELECT * FROM notification_jobs WHERE channel = 'whatsapp' ORDER BY created_at DESC LIMIT 25"
      );
      dbLogs = rows.map((r) => ({
        id: r.id,
        idempotencyKey: `wa:${r.booking_id}`,
        bookingReference: r.booking_id || "",
        recipient: r.recipient,
        templateKey: r.template_key,
        provider: configured ? "meta_cloud_api" : "mock",
        status: r.status === "failed" ? "failed" : configured ? "sent" : "mock_logged",
        attempts: Number(r.attempts || 1),
        messagePreview: "",
        errorMessage: r.error_message || undefined,
        createdAt: r.created_at,
        sentAt: r.sent_at || undefined,
      }));
    } catch {
      dbLogs = [];
    }
  }

  const seen = new Set(memoryLogs.map((l) => l.id));
  const merged = [...memoryLogs, ...dbLogs.filter((d) => !seen.has(d.id))].slice(0, 25);

  return {
    configured,
    provider: configured ? "meta_cloud_api" : "mock",
    clinicRecipientMasked: getClinicWhatsAppRecipientMasked(),
    templateConfigured: Boolean((process.env.WHATSAPP_TEMPLATE_NAME || "").trim()),
    logs: merged,
  };
}

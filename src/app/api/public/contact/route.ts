import { NextResponse } from "next/server";
import { saveInquiryPersistent } from "@/lib/server/crm";
import {
  sendEmail,
  SendEmailResult,
  renderContactInquiryAdminEmail,
  renderContactAcknowledgmentClientEmail,
  renderGeneralAppointmentAdminEmail,
  renderGeneralAppointmentClientEmail,
  getAdminNotificationEmail,
  getEmailReplyTo,
} from "@/lib/server/email";
import { sendClinicWhatsAppNotification, WhatsAppDispatchResult } from "@/lib/server/whatsapp";
import { verifyTurnstileToken } from "@/lib/server/turnstile";
import {
  checkAndConsumeRateLimit,
  getVerifiedClientIp,
  isRequestTooLarge,
} from "@/lib/server/rate-limit";

const ALLOWED_VISIT_PURPOSES = [
  "General Eye Check-up",
  "Consultation",
  "Enquiry",
  "Other",
] as const;

export async function POST(request: Request) {
  try {
    if (isRequestTooLarge(request, 65536)) {
      return NextResponse.json({ error: "Request payload too large." }, { status: 413 });
    }

    let body: Record<string, any>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }

    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }

    // Anti-spam honeypot check before any side effects
    if (body.website_url_hp && String(body.website_url_hp).trim().length > 0) {
      return NextResponse.json({ error: "Invalid submission." }, { status: 400 });
    }

    // Mandatory Turnstile verification (action derived from validated requestType)
    const expectedAction =
      body.requestType === "general_appointment" ? "general_appointment" : "contact";
    const clientIp = getVerifiedClientIp(request);

    const turnstile = await verifyTurnstileToken({
      token: body.turnstileToken,
      expectedAction,
      remoteIp: clientIp,
    });
    if (!turnstile.valid) {
      const status = turnstile.code === "VERIFICATION_UNAVAILABLE" ? 503 : 400;
      return NextResponse.json(
        { error: turnstile.error || "Security verification failed." },
        { status }
      );
    }

    // Persistent rate limiting (per-IP, per-email, per-phone)
    const ipLimit = await checkAndConsumeRateLimit({
      key: `contact:ip:${clientIp}`,
      maxAttempts: 12,
      windowSeconds: 900,
    });
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: "Too many requests from your connection. Please wait a few minutes and try again." },
        { status: 429, headers: { "Retry-After": String(ipLimit.retryAfterSeconds) } }
      );
    }

    const rawEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (rawEmail) {
      const emailLimit = await checkAndConsumeRateLimit({
        key: `contact:email:${rawEmail}`,
        maxAttempts: 5,
        windowSeconds: 1800,
      });
      if (!emailLimit.allowed) {
        return NextResponse.json(
          { error: "Too many recent requests for this email address. Please try again later." },
          { status: 429, headers: { "Retry-After": String(emailLimit.retryAfterSeconds) } }
        );
      }
    }

    const rawPhone = typeof body.phone === "string" ? body.phone.replace(/\D/g, "") : "";
    if (rawPhone.length >= 8) {
      const phoneLimit = await checkAndConsumeRateLimit({
        key: `contact:phone:${rawPhone}`,
        maxAttempts: 5,
        windowSeconds: 1800,
      });
      if (!phoneLimit.allowed) {
        return NextResponse.json(
          { error: "Too many recent requests for this phone number. Please try again later." },
          { status: 429, headers: { "Retry-After": String(phoneLimit.retryAfterSeconds) } }
        );
      }
    }
    if (body.website_url_hp) {
      return NextResponse.json({ success: true, message: "Thank you for reaching out." });
    }

    const requestType = body.requestType;

    // ─────────────────────────────────────────────────────────────────────────
    // 1. GENERAL APPOINTMENT REQUEST (/book simple appointment form)
    // ─────────────────────────────────────────────────────────────────────────
    if (requestType === "general_appointment") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const phone = typeof body.phone === "string" ? body.phone.trim() : "";
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const visitPurpose =
        typeof body.visitPurpose === "string" &&
        ALLOWED_VISIT_PURPOSES.includes(body.visitPurpose as (typeof ALLOWED_VISIT_PURPOSES)[number])
          ? body.visitPurpose
          : "General Eye Check-up";
      const preferredDate =
        typeof body.preferredDate === "string" ? body.preferredDate.trim() : "";
      const preferredTime =
        typeof body.preferredTime === "string" ? body.preferredTime.trim() : "";
      const notes = typeof body.message === "string" ? body.message.trim() : "";

      if (name.length < 2) {
        return NextResponse.json({ error: "Please enter your full name." }, { status: 400 });
      }
      if (phone.replace(/\D/g, "").length < 8) {
        return NextResponse.json(
          { error: "Please enter a valid mobile number." },
          { status: 400 }
        );
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json(
          { error: "Please enter a valid email address." },
          { status: 400 }
        );
      }
      if (preferredDate && !/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) {
        return NextResponse.json(
          { error: "Please enter a valid preferred date." },
          { status: 400 }
        );
      }

      const structuredSummary = [
        `Request Type: General Appointment Request`,
        `Visit Purpose: ${visitPurpose}`,
        `Preferred Date: ${preferredDate || "Not specified"}`,
        `Preferred Time: ${preferredTime || "Not specified"}`,
        notes ? `\nVisitor Notes:\n${notes}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const inquiry = await saveInquiryPersistent({
        name,
        email,
        phone,
        subject: `General Appointment Request — ${visitPurpose}`,
        category: "General Appointment Request",
        message: structuredSummary,
        source: "contact_form",
      });

      const adminEmail = getAdminNotificationEmail();
      let adminEmailResult: SendEmailResult = {
        success: false,
        provider: "resend",
        status: "failed",
        error: "Skipped",
      };
      let customerEmailResult: SendEmailResult = {
        success: false,
        provider: "resend",
        status: "failed",
        error: "Skipped",
      };

      try {
        const adminTpl = renderGeneralAppointmentAdminEmail({
          reference: inquiry.reference,
          name: inquiry.name,
          phone: inquiry.phone || phone,
          email: inquiry.email,
          visitPurpose,
          preferredDate: preferredDate || undefined,
          preferredTime: preferredTime || undefined,
          message: notes || undefined,
        });
        adminEmailResult = await sendEmail({
          to: adminEmail,
          subject: `General Appointment Request [${inquiry.reference}] — ${inquiry.name}`,
          html: adminTpl.html,
          text: adminTpl.text,
          replyTo: inquiry.email,
          templateKey: "general_appointment_admin",
        });
      } catch (adminErr: any) {
        adminEmailResult = {
          success: false,
          provider: "resend",
          status: "failed",
          error: adminErr.message,
        };
        console.warn("[General Appointment Admin Email Notice]:", adminErr.message);
      }

      try {
        const clientTpl = renderGeneralAppointmentClientEmail({
          reference: inquiry.reference,
          name: inquiry.name,
          visitPurpose,
          preferredDate: preferredDate || undefined,
          preferredTime: preferredTime || undefined,
        });
        customerEmailResult = await sendEmail({
          to: inquiry.email,
          subject: `Appointment Request Received [${inquiry.reference}] — Auro Perfect Vision`,
          html: clientTpl.html,
          text: clientTpl.text,
          replyTo: getEmailReplyTo(),
          templateKey: "general_appointment_client",
        });
      } catch (clientErr: any) {
        customerEmailResult = {
          success: false,
          provider: "resend",
          status: "failed",
          error: clientErr.message,
        };
        console.warn("[General Appointment Client Email Notice]:", clientErr.message);
      }

      let clinicWhatsAppResult: WhatsAppDispatchResult = {
        success: false,
        provider: "mock",
        status: "failed",
        error: "Skipped",
      };
      try {
        clinicWhatsAppResult = await sendClinicWhatsAppNotification({
          idempotencyKey: `wa:inquiry:${inquiry.reference}`,
          bookingReference: inquiry.reference,
          customerName: inquiry.name,
          customerPhone: inquiry.phone || phone,
          appointmentType: "General Consultation",
          serviceName: visitPurpose,
          requestedDate: preferredDate || undefined,
          requestedTime: preferredTime || undefined,
          statusLabel: "Pending Request",
        });
      } catch (waErr: unknown) {
        clinicWhatsAppResult = {
          success: false,
          provider: "mock",
          status: "failed",
          error: waErr instanceof Error ? waErr.message : "WhatsApp dispatch error",
        };
      }

      return NextResponse.json({
        success: true,
        reference: inquiry.reference,
        inquiry,
        notifications: {
          adminEmail: adminEmailResult,
          customerEmail: customerEmailResult,
          clinicWhatsApp: clinicWhatsAppResult,
        },
        message:
          "Thank you. Our team has received your request and will contact you to confirm your appointment.",
      });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 2. STANDARD CONTACT PAGE INQUIRY (/contact)
    // ─────────────────────────────────────────────────────────────────────────
    const { name, email, phone, subject, category, message } = body;

    if (!name || typeof name !== "string" || name.trim().length < 2) {
      return NextResponse.json({ error: "Please enter your full name." }, { status: 400 });
    }

    if (!email || typeof email !== "string" || !email.includes("@")) {
      return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
    }

    if (!subject || typeof subject !== "string" || subject.trim().length < 3) {
      return NextResponse.json({ error: "Please enter a message subject." }, { status: 400 });
    }

    if (!message || typeof message !== "string" || message.trim().length < 10) {
      return NextResponse.json(
        { error: "Please write a message with at least 10 characters." },
        { status: 400 }
      );
    }

    const inquiry = await saveInquiryPersistent({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      phone: phone ? String(phone).trim() : "",
      subject: subject.trim(),
      category: category || "General Inquiry",
      message: message.trim(),
      source: "contact_form",
    });

    const adminEmail = getAdminNotificationEmail();

    try {
      const adminTemplate = renderContactInquiryAdminEmail({
        name: inquiry.name,
        email: inquiry.email,
        phone: inquiry.phone,
        category: inquiry.category,
        subject: inquiry.subject,
        message: inquiry.message,
        reference: inquiry.reference,
      });
      await sendEmail({
        to: adminEmail,
        subject: `New Inquiry [${inquiry.reference}]: ${inquiry.subject}`,
        html: adminTemplate.html,
        text: adminTemplate.text,
        replyTo: inquiry.email,
        templateKey: "contact_inquiry_admin",
      });
    } catch (adminErr: any) {
      console.warn("[Contact Admin Email Dispatch Notice]:", adminErr.message);
    }

    try {
      const clientTemplate = renderContactAcknowledgmentClientEmail({
        name: inquiry.name,
        reference: inquiry.reference,
        subject: inquiry.subject,
      });
      await sendEmail({
        to: inquiry.email,
        subject: `Inquiry Received [${inquiry.reference}] — Auro Perfect Vision`,
        html: clientTemplate.html,
        text: clientTemplate.text,
        replyTo: getEmailReplyTo(),
        templateKey: "contact_acknowledgment_client",
      });
    } catch (clientErr: any) {
      console.warn("[Contact Client Acknowledgment Dispatch Notice]:", clientErr.message);
    }

    return NextResponse.json({
      success: true,
      reference: inquiry.reference,
      message:
        "Thank you for contacting Auro Perfect Vision. Our educators will respond to your inquiry shortly.",
    });
  } catch (err: any) {
    console.error("[Contact / Appointment Request Error]:", err);
    return NextResponse.json(
      { error: err.message || "Unable to submit your request right now. Please try again." },
      { status: 500 }
    );
  }
}

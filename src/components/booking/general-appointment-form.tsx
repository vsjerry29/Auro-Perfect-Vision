"use client";

import React, { useState } from "react";
import { CheckCircle2, AlertCircle, Send, RefreshCw } from "lucide-react";
import { TurnstileWidget } from "@/components/security/turnstile-widget";

const VISIT_PURPOSES = [
  "General Eye Check-up",
  "Consultation",
  "Enquiry",
  "Other",
] as const;

const PREFERRED_TIME_WINDOWS = [
  "Morning (10:30 AM – 1:30 PM)",
  "Afternoon (2:30 PM – 5:30 PM)",
  "Evening (5:30 PM – 8:30 PM)",
] as const;

export function GeneralAppointmentForm() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [visitPurpose, setVisitPurpose] = useState<string>("General Eye Check-up");
  const [preferredDate, setPreferredDate] = useState("");
  const [preferredTime, setPreferredTime] = useState("");
  const [message, setMessage] = useState("");
  const [websiteHp, setWebsiteHp] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }
    if (phone.replace(/\D/g, "").length < 8) {
      setError("Please enter a valid mobile number.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!turnstileToken) {
      setError("Please complete the security verification check before submitting.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/public/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestType: "general_appointment",
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          visitPurpose,
          preferredDate: preferredDate || undefined,
          preferredTime: preferredTime || undefined,
          message: message.trim() || undefined,
          website_url_hp: websiteHp,
          turnstileToken,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data?.reference) {
        throw new Error(
          data?.error || "Unable to submit your request right now. Please try again."
        );
      }

      setSubmittedRef(data.reference);
    } catch (err: any) {
      setError(err?.message || "Unable to submit your request right now. Please try again.");
      setTurnstileToken("");
      setTurnstileResetSignal((n) => n + 1);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = () => {
    setSubmittedRef(null);
    setName("");
    setPhone("");
    setEmail("");
    setVisitPurpose("General Eye Check-up");
    setPreferredDate("");
    setPreferredTime("");
    setMessage("");
    setError(null);
  };

  if (submittedRef) {
    return (
      <div className="bg-white rounded-3xl border border-emerald-200 p-8 sm:p-10 shadow-sm space-y-6">
        <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
          <CheckCircle2 className="w-7 h-7" />
        </div>

        <div className="space-y-2">
          <h2 className="font-sora text-2xl sm:text-3xl font-bold text-brand-charcoal">
            Appointment Request Received
          </h2>
          <p className="font-inter text-sm sm:text-base text-brand-secondary leading-relaxed">
            Thank you. Our team has received your request and will contact you to confirm your appointment.
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[#FAF9FC] border border-brand-gray/80 space-y-2.5 text-xs font-inter">
          <div className="flex justify-between items-center gap-4">
            <span className="text-brand-secondary">Reference Number</span>
            <span className="font-mono font-bold text-sm text-brand-purple">
              {submittedRef}
            </span>
          </div>
          <div className="flex justify-between items-center gap-4">
            <span className="text-brand-secondary">Visit Purpose</span>
            <span className="font-semibold text-brand-charcoal">{visitPurpose}</span>
          </div>
          {preferredDate && (
            <div className="flex justify-between items-center gap-4">
              <span className="text-brand-secondary">Preferred Date</span>
              <span className="font-semibold text-brand-charcoal">{preferredDate}</span>
            </div>
          )}
          {preferredTime && (
            <div className="flex justify-between items-center gap-4">
              <span className="text-brand-secondary">Preferred Time</span>
              <span className="font-semibold text-brand-charcoal">{preferredTime}</span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center justify-center px-5 py-3 rounded-xl border border-brand-gray bg-white hover:bg-brand-lavender/30 text-brand-purple font-sora text-xs font-bold transition-colors cursor-pointer"
        >
          Submit Another Request
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white rounded-3xl border border-brand-gray/80 p-6 sm:p-8 shadow-sm space-y-6"
      noValidate
    >
      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs sm:text-sm font-inter flex items-start gap-2.5"
        >
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Honeypot field for spam bots */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor="website_url_hp">Website</label>
        <input
          id="website_url_hp"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={websiteHp}
          onChange={(e) => setWebsiteHp(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div className="sm:col-span-2">
          <label
            htmlFor="general-full-name"
            className="block text-xs font-sora font-semibold text-brand-charcoal mb-1.5"
          >
            Full Name <span className="text-brand-orange">*</span>
          </label>
          <input
            id="general-full-name"
            name="name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Enter your full name"
            className="w-full px-4 py-3 rounded-2xl border border-brand-gray bg-[#FAF9FC] focus:bg-white text-sm font-inter text-brand-charcoal focus:outline-none focus:ring-2 focus:ring-brand-purple/40 focus:border-brand-purple transition-all"
          />
        </div>

        <div>
          <label
            htmlFor="general-phone"
            className="block text-xs font-sora font-semibold text-brand-charcoal mb-1.5"
          >
            Mobile Number <span className="text-brand-orange">*</span>
          </label>
          <input
            id="general-phone"
            name="phone"
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98765 43210"
            className="w-full px-4 py-3 rounded-2xl border border-brand-gray bg-[#FAF9FC] focus:bg-white text-sm font-inter text-brand-charcoal focus:outline-none focus:ring-2 focus:ring-brand-purple/40 focus:border-brand-purple transition-all"
          />
        </div>

        <div>
          <label
            htmlFor="general-email"
            className="block text-xs font-sora font-semibold text-brand-charcoal mb-1.5"
          >
            Email Address <span className="text-brand-orange">*</span>
          </label>
          <input
            id="general-email"
            name="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full px-4 py-3 rounded-2xl border border-brand-gray bg-[#FAF9FC] focus:bg-white text-sm font-inter text-brand-charcoal focus:outline-none focus:ring-2 focus:ring-brand-purple/40 focus:border-brand-purple transition-all"
          />
        </div>

        <div className="sm:col-span-2">
          <label
            htmlFor="general-visit-purpose"
            className="block text-xs font-sora font-semibold text-brand-charcoal mb-1.5"
          >
            Visit Purpose
          </label>
          <select
            id="general-visit-purpose"
            name="visitPurpose"
            value={visitPurpose}
            onChange={(e) => setVisitPurpose(e.target.value)}
            className="w-full px-4 py-3 rounded-2xl border border-brand-gray bg-[#FAF9FC] focus:bg-white text-sm font-inter text-brand-charcoal focus:outline-none focus:ring-2 focus:ring-brand-purple/40 focus:border-brand-purple transition-all"
          >
            {VISIT_PURPOSES.map((purpose) => (
              <option key={purpose} value={purpose}>
                {purpose}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="general-preferred-date"
            className="block text-xs font-sora font-semibold text-brand-charcoal mb-1.5"
          >
            Preferred Date <span className="text-brand-secondary font-normal">(Optional)</span>
          </label>
          <input
            id="general-preferred-date"
            name="preferredDate"
            type="date"
            value={preferredDate}
            onChange={(e) => setPreferredDate(e.target.value)}
            className="w-full px-4 py-3 rounded-2xl border border-brand-gray bg-[#FAF9FC] focus:bg-white text-sm font-inter text-brand-charcoal focus:outline-none focus:ring-2 focus:ring-brand-purple/40 focus:border-brand-purple transition-all"
          />
        </div>

        <div>
          <label
            htmlFor="general-preferred-time"
            className="block text-xs font-sora font-semibold text-brand-charcoal mb-1.5"
          >
            Preferred Time <span className="text-brand-secondary font-normal">(Optional)</span>
          </label>
          <select
            id="general-preferred-time"
            name="preferredTime"
            value={preferredTime}
            onChange={(e) => setPreferredTime(e.target.value)}
            className="w-full px-4 py-3 rounded-2xl border border-brand-gray bg-[#FAF9FC] focus:bg-white text-sm font-inter text-brand-charcoal focus:outline-none focus:ring-2 focus:ring-brand-purple/40 focus:border-brand-purple transition-all"
          >
            <option value="">No preference</option>
            {PREFERRED_TIME_WINDOWS.map((slot) => (
              <option key={slot} value={slot}>
                {slot}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label
            htmlFor="general-message"
            className="block text-xs font-sora font-semibold text-brand-charcoal mb-1.5"
          >
            Message <span className="text-brand-secondary font-normal">(Optional)</span>
          </label>
          <textarea
            id="general-message"
            name="message"
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Share any symptoms, questions, or scheduling notes..."
            className="w-full px-4 py-3 rounded-2xl border border-brand-gray bg-[#FAF9FC] focus:bg-white text-sm font-inter text-brand-charcoal focus:outline-none focus:ring-2 focus:ring-brand-purple/40 focus:border-brand-purple transition-all"
          />
        </div>
      </div>

      <div className="pt-2">
        <TurnstileWidget
          action="general_appointment"
          onVerify={setTurnstileToken}
          onExpire={() => setTurnstileToken("")}
          resetSignal={turnstileResetSignal}
        />
      </div>

      <div className="pt-2">
        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-2xl bg-brand-orange hover:bg-brand-orangeHover text-white font-sora font-bold text-sm shadow-md hover:shadow-lg transition-all disabled:opacity-60 cursor-pointer"
        >
          {isSubmitting ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>Sending Request...</span>
            </>
          ) : (
            <>
              <Send className="w-4 h-4" />
              <span>Request Appointment</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}

import React from "react";
import type { Metadata } from "next";
import { GeneralAppointmentForm } from "@/components/booking/general-appointment-form";
import { Clock, Mail, MapPin, Phone, ShieldCheck } from "lucide-react";

export const metadata: Metadata = {
  title: "Book an Appointment | Auro Perfect Vision (APV) — Pondicherry",
  description:
    "Request an appointment for a general eye check-up, consultation or enquiry at Auro Perfect Vision (APV), Pondicherry.",
};

export default function BookPage() {
  return (
    <main className="bg-[#FAF9FC] min-h-screen pb-24">
      {/* Page Header */}
      <section className="pt-14 pb-10 bg-white border-b border-brand-gray/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl space-y-3">
            <h1 className="font-sora text-3xl sm:text-4xl lg:text-5xl font-extrabold text-brand-charcoal tracking-tight">
              Book an Appointment
            </h1>
            <p className="font-inter text-sm sm:text-base text-brand-secondary leading-relaxed">
              Request an appointment for a general eye check-up, consultation or enquiry. Our team will contact you to confirm the details.
            </p>
          </div>
        </div>
      </section>

      {/* Main General Appointment Request Workspace */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          <div className="lg:col-span-8">
            <GeneralAppointmentForm />
          </div>

          {/* Pondicherry Centre Information Sidebar */}
          <aside className="lg:col-span-4 space-y-5">
            <div className="bg-white rounded-3xl border border-brand-gray/80 p-6 shadow-sm space-y-4">
              <h2 className="font-sora text-base font-bold text-brand-charcoal">
                Centre Information
              </h2>

              <div className="space-y-3.5 text-xs font-inter text-brand-secondary">
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-brand-purple shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-brand-charcoal block">
                      Auro Perfect Vision (APV)
                    </span>
                    <span>
                      Tresor Nursing Home, 9, St Louis St, White Town, Puducherry – 605001, India.
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-brand-orange shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-brand-charcoal block">
                      Clinic Hours
                    </span>
                    <span>Monday – Saturday: 10:30 AM – 8:30 PM IST (Closed Sundays)</span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <Phone className="w-4 h-4 text-brand-purple shrink-0" />
                  <a
                    href="tel:+919489763451"
                    className="font-semibold text-brand-charcoal hover:text-brand-purple transition-colors"
                  >
                    +91 94897 63451
                  </a>
                </div>

                <div className="flex items-center gap-2.5">
                  <Mail className="w-4 h-4 text-brand-purple shrink-0" />
                  <a
                    href="mailto:auroperfectvision@gmail.com"
                    className="font-semibold text-brand-charcoal hover:text-brand-purple transition-colors"
                  >
                    auroperfectvision@gmail.com
                  </a>
                </div>
              </div>
            </div>

            <div className="bg-brand-lavender/40 rounded-3xl border border-brand-purple/20 p-6 space-y-2.5">
              <div className="flex items-center gap-2 font-sora text-xs font-bold text-brand-purple">
                <ShieldCheck className="w-4 h-4 text-brand-orange" />
                <span>Personal Confirmation</span>
              </div>
              <p className="text-xs font-inter text-brand-secondary leading-relaxed">
                Our clinic team reviews every request and contacts you by phone or email to finalize your visit timing.
              </p>
            </div>
          </aside>
        </div>
      </section>
    </main>
  );
}

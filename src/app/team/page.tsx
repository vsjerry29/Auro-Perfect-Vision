import React from "react";
import Link from "next/link";
import { getEffectiveTherapists } from "@/lib/server/cms";
import { Award, Calendar, UserCheck } from "lucide-react";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Doctors & Specialists | Auro Perfect Vision (APV) — Pondicherry",
  description:
    "Meet our Senior Ophthalmologists at Auro Perfect Vision (APV), Centre for Integral Vision Care in Pondicherry.",
};

function getInitials(name: string): string {
  const clean = name.replace(/^Dr\.?\s+/i, "").trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export default async function TeamDirectoryPage() {
  const therapists = await getEffectiveTherapists(false); // published & active only

  return (
    <div className="bg-[#FAF9FC] min-h-screen pb-24">
      {/* Header */}
      <section className="pt-20 pb-16 bg-white border-b border-brand-gray/80">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
          <h1 className="font-sora text-4xl sm:text-5xl font-extrabold text-brand-charcoal tracking-tight">
            Meet Our <span className="text-brand-purple">Doctors</span>
          </h1>
          <p className="font-inter text-base text-brand-secondary max-w-xl mx-auto leading-relaxed">
            Senior Ophthalmologists at Auro Perfect Vision (APV), Centre for Integral Vision Care, Pondicherry.
          </p>
        </div>
      </section>

      {/* Doctor Profiles Grid */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {therapists.map((therapist) => (
            <article
              key={therapist.id}
              className="bg-white rounded-3xl overflow-hidden border border-brand-gray/80 shadow-[0_4px_24px_rgba(0,0,0,0.04)] p-8 flex flex-col justify-between space-y-6"
            >
              <div className="flex items-center gap-5">
                <div className="w-24 h-24 rounded-2xl overflow-hidden shrink-0 border-2 border-brand-purple/20 shadow-sm bg-brand-lavender/50 flex items-center justify-center">
                  {therapist.photoUrl ? (
                    <img
                      src={therapist.photoUrl}
                      alt={therapist.displayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-brand-purple">
                      <UserCheck className="w-7 h-7 text-brand-orange mb-0.5" />
                      <span className="font-sora text-sm font-bold tracking-wider">
                        {getInitials(therapist.displayName)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <h2 className="font-sora text-2xl font-bold text-brand-charcoal">
                    {therapist.displayName}
                  </h2>
                  <p className="font-inter text-xs font-bold text-brand-orange uppercase tracking-wider">
                    {therapist.roleTitle}
                  </p>
                  {therapist.qualifications && (
                    <p className="font-inter text-xs text-brand-secondary flex items-center gap-1.5 pt-1">
                      <Award className="w-3.5 h-3.5 text-brand-purple shrink-0" />
                      <span>{therapist.qualifications}</span>
                    </p>
                  )}
                </div>
              </div>

              {therapist.bio && (
                <div>
                  <h3 className="text-xs uppercase font-inter font-bold tracking-wider text-brand-secondary mb-2">
                    Profile
                  </h3>
                  <p className="font-inter text-sm text-brand-secondary leading-relaxed">
                    {therapist.bio}
                  </p>
                </div>
              )}

              {therapist.specialties && therapist.specialties.length > 0 && (
                <div>
                  <h3 className="text-xs uppercase font-inter font-bold tracking-wider text-brand-secondary mb-2">
                    Areas of Focus
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {therapist.specialties.map((spec, i) => (
                      <span
                        key={i}
                        className="px-3 py-1 rounded-full text-xs font-inter font-medium bg-brand-lavender text-brand-purple border border-brand-purple/10"
                      >
                        {spec}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>

        {/* Global Appointment CTA */}
        <div className="bg-white rounded-3xl border border-brand-gray/80 p-8 text-center space-y-4 shadow-sm">
          <h2 className="font-sora text-xl sm:text-2xl font-bold text-brand-charcoal">
            Schedule a Visit at Auro Perfect Vision
          </h2>
          <p className="font-inter text-sm text-brand-secondary max-w-lg mx-auto">
            Request an appointment for a general eye check-up, consultation, or enquiry and our clinic team will confirm your visit.
          </p>
          <div>
            <Link
              href="/book"
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-brand-orange hover:bg-brand-orangeHover text-white font-sora text-sm font-bold shadow-orange-glow transition-all"
            >
              <Calendar className="w-4 h-4" />
              <span>Book Appointment</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

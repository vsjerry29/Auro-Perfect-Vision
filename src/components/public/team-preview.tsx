"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, UserCheck } from "lucide-react";
import { Therapist } from "@/lib/types";

interface TeamPreviewProps {
  initialTherapists?: Therapist[];
}

function getInitials(name: string): string {
  const clean = name.replace(/^Dr\.?\s+/i, "").trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function TeamPreview({ initialTherapists }: TeamPreviewProps) {
  const therapists = initialTherapists || [];

  return (
    <section className="py-16 lg:py-24 bg-white border-b border-brand-gray">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-12 gap-6">
          <div className="space-y-2 max-w-2xl text-left">
            <h2 className="font-sora text-3xl sm:text-4xl font-bold text-brand-charcoal tracking-tight">
              Meet Our Senior Ophthalmologists
            </h2>
            <p className="font-inter text-sm sm:text-base text-brand-secondary">
              Dedicated clinical specialists at Auro Perfect Vision (APV), Pondicherry.
            </p>
          </div>

          <Link
            href="/team"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-gray hover:bg-brand-lavender text-brand-purple font-sora text-xs font-bold transition-colors self-start md:self-auto"
          >
            <span>View Team</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* Balanced Doctor Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-4xl mx-auto">
          {therapists.map((therapist) => (
            <div
              key={therapist.id}
              className="bg-white rounded-3xl overflow-hidden border border-brand-gray hover:border-brand-purple/40 shadow-subtle hover:shadow-card transition-all p-7 sm:p-8 flex items-center gap-6 group"
            >
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden shrink-0 border-2 border-brand-lavender shadow-sm bg-brand-lavender/50 flex items-center justify-center">
                {therapist.photoUrl ? (
                  <img
                    src={therapist.photoUrl}
                    alt={therapist.displayName}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center text-brand-purple">
                    <UserCheck className="w-6 h-6 text-brand-orange mb-0.5" />
                    <span className="font-sora text-sm font-bold tracking-wider">
                      {getInitials(therapist.displayName)}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 flex-1 text-left">
                <h3 className="font-sora text-xl font-bold text-brand-charcoal group-hover:text-brand-purple transition-colors">
                  {therapist.displayName}
                </h3>
                <p className="text-xs font-inter font-bold text-brand-orange tracking-wide uppercase">
                  {therapist.roleTitle}
                </p>
                {therapist.bio && (
                  <p className="text-xs font-inter text-brand-secondary leading-relaxed line-clamp-3 pt-1">
                    {therapist.bio}
                  </p>
                )}
                {therapist.specialties && therapist.specialties.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {therapist.specialties.slice(0, 3).map((spec, i) => (
                      <span
                        key={i}
                        className="px-2.5 py-0.5 rounded-lg bg-brand-lavender text-brand-purple font-inter text-[10px] font-semibold"
                      >
                        {spec}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

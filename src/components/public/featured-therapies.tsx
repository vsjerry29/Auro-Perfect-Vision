"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Clock, MapPin, Globe, Users, User, ArrowRight, Calendar, Sparkles } from "lucide-react";
import { Offering, ServiceCategory } from "@/lib/types";
import { SafeImage } from "@/components/ui/safe-image";

interface FeaturedTherapiesProps {
  initialOfferings?: Offering[];
  initialCategories?: ServiceCategory[];
}

export function FeaturedTherapies({ initialOfferings, initialCategories }: FeaturedTherapiesProps) {
  const offerings = (initialOfferings || []).filter((o) => o.isPublished !== false);
  const [activeCategory, setActiveCategory] = useState<string>("all");

  const categoryCounts = React.useMemo(() => {
    const countsByLower = new Map<string, { name: string; count: number }>();
    for (const item of offerings) {
      const cat = (item.category || "Uncategorized").trim() || "Uncategorized";
      const key = cat.toLowerCase();
      const prev = countsByLower.get(key);
      if (prev) prev.count += 1;
      else countsByLower.set(key, { name: cat, count: 1 });
    }

    const ordered: Array<{ name: string; count: number }> = [];
    const used = new Set<string>();
    for (const c of initialCategories || []) {
      const key = c.name.trim().toLowerCase();
      const entry = countsByLower.get(key);
      if (entry && entry.count > 0 && !used.has(key)) {
        ordered.push({ name: c.name, count: entry.count });
        used.add(key);
      }
    }
    for (const [key, entry] of countsByLower.entries()) {
      if (!used.has(key) && entry.count > 0) {
        ordered.push(entry);
      }
    }
    return ordered;
  }, [offerings, initialCategories]);

  const filteredOfferings =
    activeCategory === "all"
      ? offerings
      : offerings.filter(
          (item) => (item.category || "Uncategorized").trim().toLowerCase() === activeCategory.trim().toLowerCase()
        );

  if (offerings.length === 0) {
    return (
      <section className="py-16 lg:py-24 bg-white border-b border-brand-gray">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
          <h2 className="font-sora text-3xl font-bold text-brand-charcoal tracking-tight">
            Our Services
          </h2>
          <p className="font-inter text-sm text-brand-secondary max-w-xl mx-auto">
            No services are currently published. Please check back soon or book a general appointment directly with our Pondicherry desk.
          </p>
          <Link
            href="/book"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-orange hover:bg-brand-orangeHover text-white font-sora text-xs font-bold transition-all"
          >
            <span>Book an Appointment</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="py-16 lg:py-24 bg-white border-b border-brand-gray">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header with Filter Tabs */}
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-12 gap-6">
          <div className="space-y-2 max-w-2xl text-left">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-lavender text-brand-purple text-xs font-inter font-bold uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5 text-brand-orange" />
              <span>Tailored Vision Care</span>
            </div>
            <h2 className="font-sora text-3xl sm:text-4xl font-bold text-brand-charcoal tracking-tight">
              Our Services
            </h2>
            <p className="font-inter text-sm sm:text-base text-brand-secondary">
              Explore our published vision care sessions, therapies, and programmes in Pondicherry.
            </p>
          </div>

          {/* Dynamic Category Filter Pills (empty categories hidden) */}
          <div className="flex flex-wrap items-center gap-2 bg-brand-gray p-1.5 rounded-2xl self-start md:self-auto border border-brand-gray">
            <button
              onClick={() => setActiveCategory("all")}
              className={`px-4 py-2 text-xs font-sora font-semibold rounded-xl transition-all ${
                activeCategory === "all"
                  ? "bg-brand-purple text-white shadow-sm"
                  : "text-brand-secondary hover:text-brand-charcoal"
              }`}
            >
              All Services ({offerings.length})
            </button>
            {categoryCounts.map((cat) => (
              <button
                key={cat.name}
                onClick={() => setActiveCategory(cat.name)}
                className={`px-4 py-2 text-xs font-sora font-semibold rounded-xl transition-all ${
                  activeCategory === cat.name
                    ? "bg-brand-purple text-white shadow-sm"
                    : "text-brand-secondary hover:text-brand-charcoal"
                }`}
              >
                {cat.name} ({cat.count})
              </button>
            ))}
          </div>
        </div>

        {/* Offerings Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {filteredOfferings.map((offering) => {
            const priceVal = offering.price?.inr || (offering as any).priceINR || 3500;
            const durationLabel = offering.isFlagshipProgramme
              ? "7 Days / 6 Nights"
              : `${offering.durationMinutes} Minutes`;

            return (
              <div
                key={offering.id}
                className="group bg-white rounded-3xl overflow-hidden border border-brand-gray hover:border-brand-purple/40 shadow-subtle hover:shadow-card transition-all duration-300 flex flex-col justify-between transform hover:-translate-y-1"
              >
                <div>
                  {/* Photo Container */}
                  <div className="relative aspect-[16/10] overflow-hidden bg-brand-gray">
                    <SafeImage
                      src={offering.imageUrl}
                      alt={offering.title}
                      fallbackLabel={offering.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      loading="lazy"
                    />
                    <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                      {offering.isFlagshipProgramme ? (
                        <span className="px-3 py-1 bg-brand-orange text-white text-[11px] font-sora font-bold rounded-lg shadow-sm">
                          Flagship Retreat
                        </span>
                      ) : (
                        <span className="px-3 py-1 bg-brand-purple text-white text-[11px] font-sora font-bold rounded-lg shadow-sm">
                          1:1 Session
                        </span>
                      )}
                      <span className="px-2.5 py-1 bg-white/90 backdrop-blur-sm text-brand-charcoal text-[11px] font-inter font-semibold rounded-lg shadow-xs">
                        {offering.delivery === "online"
                          ? "Global Online"
                          : offering.delivery === "onsite"
                          ? "Pondicherry On-site"
                          : "Hybrid"}
                      </span>
                    </div>

                    <div className="absolute bottom-3 right-3 bg-brand-deep/80 backdrop-blur-sm text-white px-2.5 py-1 rounded-lg text-xs font-mono font-medium flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-brand-orange" />
                      <span>{durationLabel}</span>
                    </div>
                  </div>

                  {/* Card Content */}
                  <div className="p-6 space-y-2.5">
                    <h3 className="font-sora text-lg font-bold text-brand-charcoal group-hover:text-brand-purple transition-colors leading-snug">
                      {offering.title}
                    </h3>
                    <p className="font-inter text-xs text-brand-secondary line-clamp-2 leading-relaxed">
                      {offering.shortDescription}
                    </p>
                  </div>
                </div>

                {/* Footer with Duration & Actions */}
                <div className="p-6 pt-0 border-t border-brand-gray/60 mt-4 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-inter uppercase tracking-wider text-brand-secondary block font-bold">
                      Duration
                    </span>
                    <span className="font-sora text-sm font-bold text-brand-deep">
                      {offering.isFlagshipProgramme
                        ? "7 Days / 6 Nights"
                        : `${offering.durationMinutes} Mins`}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link
                      href={`/therapies/${offering.slug}`}
                      className="px-3.5 py-2 text-xs font-sora font-semibold text-brand-purple hover:bg-brand-lavender rounded-xl transition-colors"
                    >
                      Details
                    </Link>
                    <Link
                      href={`/book/${offering.slug}`}
                      className="px-4 py-2 bg-brand-orange hover:bg-brand-orangeHover text-white text-xs font-sora font-bold rounded-xl shadow-orange-glow transition-all"
                    >
                      Book
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* View All Button */}
        <div className="mt-12 text-center">
          <Link
            href="/therapies"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-lavender hover:bg-brand-purple hover:text-white text-brand-purple font-sora text-xs font-bold transition-all"
          >
            <span>Explore Complete Therapies Catalogue</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}

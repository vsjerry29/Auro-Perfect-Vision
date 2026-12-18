"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { useDemoStore } from "@/lib/store";
import type { Offering, ServiceCategory } from "@/lib/types";

export function TherapyCategories({
  initialOfferings,
  initialCategories,
}: {
  initialOfferings?: Offering[];
  initialCategories?: ServiceCategory[];
}) {
  const { offerings: storeOfferings, categories: storeCategories } = useDemoStore();
  const source = Array.isArray(initialOfferings) ? initialOfferings : storeOfferings;
  const categories =
    Array.isArray(initialCategories) && initialCategories.length > 0
      ? initialCategories
      : storeCategories;

  const orderIndexByCat = new Map<string, number>();
  categories.forEach((c, idx) => {
    orderIndexByCat.set(c.name.trim().toLowerCase(), idx);
  });

  const published = source
    .filter((o) => o.isPublished !== false)
    .slice()
    .sort((a, b) => {
      const aIdx = orderIndexByCat.get((a.category || "Uncategorized").trim().toLowerCase()) ?? 9999;
      const bIdx = orderIndexByCat.get((b.category || "Uncategorized").trim().toLowerCase()) ?? 9999;
      return aIdx - bIdx;
    })
    .slice(0, 6);

  if (published.length === 0) return null;
  return (
    <section className="py-12 lg:py-16 bg-brand-offwhite border-b border-brand-gray">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-inter font-bold uppercase tracking-wider text-brand-orange mb-1">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Explore Holistic Pathways</span>
            </div>
            <h2 className="font-sora text-2xl sm:text-3xl font-bold text-brand-charcoal">
              Quick Therapy Discovery
            </h2>
          </div>
          <Link
            href="/therapies"
            className="text-xs font-sora font-bold text-brand-purple hover:text-brand-violet flex items-center gap-1 group self-start sm:self-auto"
          >
            <span>View All Services</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </Link>
        </div>

        {/* Categories Rail / Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {published.map((item) => (
            <Link
              key={item.id}
              href={`/therapies/${item.slug}`}
              className="bg-white p-3.5 rounded-2xl border border-brand-gray hover:border-brand-purple/40 shadow-subtle hover:shadow-card transition-all duration-300 flex flex-col items-center text-center group transform hover:-translate-y-1"
            >
              {/* Circular Photo Thumbnail */}
              <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden mb-3 border-2 border-brand-lavender group-hover:border-brand-orange transition-colors">
                <img
                  src={item.imageUrl || "/images/methodology-eye-care.webp"}
                  alt={item.title}
                  className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                  loading="lazy"
                />
                {item.featured && (
                  <span className="absolute bottom-0 inset-x-0 bg-brand-deep/80 text-white text-[9px] font-sora font-semibold py-0.5 uppercase tracking-wide">
                    Featured
                  </span>
                )}
              </div>

              {/* Title & Tagline */}
              <h3 className="font-sora text-xs sm:text-sm font-bold text-brand-charcoal group-hover:text-brand-purple transition-colors leading-tight mb-1">
                {item.title}
              </h3>
              <p className="text-[11px] font-inter text-brand-secondary line-clamp-2 leading-relaxed">
                {item.shortDescription}
              </p>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

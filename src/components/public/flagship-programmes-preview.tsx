"use client";

import React from "react";
import Link from "next/link";
import { SafeImage } from "@/components/ui/safe-image";
import { Compass, CheckCircle2, ArrowRight } from "lucide-react";
import { useDemoStore } from "@/lib/store";
import type { Offering, SiteContent } from "@/lib/types";

interface FlagshipProgrammesPreviewProps {
  initialOfferings?: Offering[];
  siteContent?: Partial<SiteContent>;
}

export function FlagshipProgrammesPreview({
  initialOfferings,
  siteContent,
}: FlagshipProgrammesPreviewProps) {
  const { offerings: storeOfferings } = useDemoStore();

  if (siteContent?.featuredServiceVisible === false) return null;

  const source = Array.isArray(initialOfferings) ? initialOfferings : storeOfferings;
  const published = (source || []).filter((o) => o.isPublished !== false);

  const configuredId = siteContent?.featuredServiceId?.trim();
  // Never select an arbitrary service when a configured service is unavailable
  const programme = configuredId
    ? published.find((o) => o.id === configuredId || o.slug === configuredId)
    : undefined;

  if (!programme) return null;

  const badge = siteContent?.featuredServiceBadge !== undefined
    ? siteContent.featuredServiceBadge
    : "";
  const title = siteContent?.featuredServiceHeading !== undefined
    ? siteContent.featuredServiceHeading
    : programme.title;
  const description = siteContent?.featuredServiceDescription !== undefined
    ? siteContent.featuredServiceDescription
    : programme.shortDescription || programme.fullDescription || "";
  const location = siteContent?.featuredServiceLocation !== undefined
    ? siteContent.featuredServiceLocation
    : programme.delivery === "online"
    ? "Online Video Session"
    : "";

  const durationLabel = programme.durationMinutes
    ? `${programme.durationMinutes} mins`
    : "";
  const formatLabel =
    programme.format === "group"
      ? programme.maxCapacity && programme.maxCapacity > 1
        ? `Group (Max ${programme.maxCapacity})`
        : "Group Session"
      : "1-on-1 Individual";

  const imageUrl =
    siteContent?.featuredServiceImageUrl !== undefined
      ? siteContent.featuredServiceImageUrl
      : programme.imageUrl || "";
  const imageAlt =
    siteContent?.featuredServiceImageAlt !== undefined && siteContent.featuredServiceImageAlt !== ""
      ? siteContent.featuredServiceImageAlt
      : title || programme.title;

  // Preserve intentionally empty highlights array
  const highlights: string[] = Array.isArray(siteContent?.featuredServiceHighlights)
    ? siteContent.featuredServiceHighlights.map((h) => h.trim()).filter(Boolean)
    : [];

  const defaultDetailHref = `/therapies/${programme.slug}`;
  const defaultBookHref = `/book/${programme.slug}`;

  const primaryLabel =
    siteContent?.featuredServicePrimaryLabel !== undefined
      ? siteContent.featuredServicePrimaryLabel
      : "View Service Details";
  const primaryHref =
    siteContent?.featuredServicePrimaryLink && siteContent.featuredServicePrimaryLink.trim() !== ""
      ? siteContent.featuredServicePrimaryLink.trim()
      : defaultDetailHref;

  const secondaryLabel =
    siteContent?.featuredServiceSecondaryLabel !== undefined
      ? siteContent.featuredServiceSecondaryLabel
      : "Book Appointment";
  const secondaryHref =
    siteContent?.featuredServiceSecondaryLink && siteContent.featuredServiceSecondaryLink.trim() !== ""
      ? siteContent.featuredServiceSecondaryLink.trim()
      : defaultBookHref;

  return (
    <section className="py-16 lg:py-24 bg-brand-deep text-white relative overflow-hidden border-b border-brand-gray/10">
      {/* Background glow decoration */}
      <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-brand-violet/30 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-brand-purple/40 rounded-full blur-3xl pointer-events-none" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          {/* Left Column: Featured Service Information */}
          <div className="lg:col-span-6 space-y-6 text-left">
            {badge.trim() && (
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/20 text-brand-orange text-xs font-sora font-bold uppercase tracking-wider">
                <Compass className="w-3.5 h-3.5" />
                <span>{badge}</span>
              </div>
            )}

            {title.trim() && (
              <h2 className="font-sora text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight leading-tight">
                {title}
              </h2>
            )}

            {description.trim() && (
              <p className="font-inter text-sm sm:text-base text-white/80 leading-relaxed">
                {description}
              </p>
            )}

            {/* Key Derived Facts */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-2">
              {durationLabel && (
                <div className="bg-white/10 backdrop-blur-md p-3.5 rounded-2xl border border-white/15">
                  <span className="text-[10px] font-inter uppercase tracking-wider text-white/60 block font-semibold">
                    Duration
                  </span>
                  <span className="font-sora text-sm font-bold text-white block mt-0.5">
                    {durationLabel}
                  </span>
                </div>
              )}

              <div className="bg-white/10 backdrop-blur-md p-3.5 rounded-2xl border border-white/15">
                <span className="text-[10px] font-inter uppercase tracking-wider text-white/60 block font-semibold">
                  Format
                </span>
                <span className="font-sora text-sm font-bold text-white block mt-0.5">
                  {formatLabel}
                </span>
              </div>

              {location.trim() && (
                <div className="bg-white/10 backdrop-blur-md p-3.5 rounded-2xl border border-white/15">
                  <span className="text-[10px] font-inter uppercase tracking-wider text-white/60 block font-semibold">
                    Location
                  </span>
                  <span className="font-sora text-sm font-bold text-white block mt-0.5">
                    {location}
                  </span>
                </div>
              )}
            </div>

            {/* Editable Highlights */}
            {highlights.length > 0 && (
              <div className="space-y-2 pt-2">
                {highlights.map((item, idx) => (
                  <div key={`${item}-${idx}`} className="flex items-center gap-2 text-xs font-inter text-white/90">
                    <CheckCircle2 className="w-4 h-4 text-brand-orange shrink-0" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            )}

            {/* CTA Buttons */}
            {(primaryLabel.trim() || secondaryLabel.trim()) && (
              <div className="pt-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
                {primaryLabel.trim() && (
                  <Link
                    href={primaryHref}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-brand-orange hover:bg-brand-orangeHover text-white font-sora text-xs font-bold tracking-wide shadow-orange-glow transition-all duration-200 text-center"
                  >
                    <span>{primaryLabel}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                )}
                {secondaryLabel.trim() && (
                  <Link
                    href={secondaryHref}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/25 font-sora text-xs font-bold transition-all text-center"
                  >
                    <span>{secondaryLabel}</span>
                  </Link>
                )}
              </div>
            )}
          </div>

          {/* Right Column: Dynamic Service Image */}
          <div className="lg:col-span-6 relative">
            {imageUrl.trim() && (
              <div className="relative mx-auto max-w-lg lg:max-w-none">
                <div className="aspect-[4/3] rounded-3xl overflow-hidden shadow-2xl border-4 border-white/20 bg-brand-purple">
                  <SafeImage
                    src={imageUrl}
                    alt={imageAlt}
                    fallbackLabel={title || programme.title}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

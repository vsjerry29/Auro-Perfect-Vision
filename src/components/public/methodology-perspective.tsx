"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Eye, CheckCircle2 } from "lucide-react";
import type { PerspectiveFeature, SiteContent } from "@/lib/types";

export function MethodologyPerspective({ siteContent }: { siteContent?: Partial<SiteContent> }) {
  if (siteContent?.perspectiveVisible === false) return null;

  // Use nullish coalescing so intentionally empty strings / empty arrays are preserved
  const badge =
    siteContent?.perspectiveBadge !== undefined
      ? siteContent.perspectiveBadge
      : "";
  const heading =
    siteContent?.perspectiveHeading !== undefined
      ? siteContent.perspectiveHeading
      : "A Different Perspective on Eye Care & Clarity";
  const description =
    siteContent?.perspectiveDescription !== undefined
      ? siteContent.perspectiveDescription
      : "";
  const imageUrl =
    siteContent?.perspectiveImageUrl !== undefined
      ? siteContent.perspectiveImageUrl
      : "/images/methodology-eye-care.webp";
  const imageAlt =
    siteContent?.perspectiveImageAlt !== undefined && siteContent.perspectiveImageAlt !== ""
      ? siteContent.perspectiveImageAlt
      : heading || "Eye Care & Clarity";
  const features: PerspectiveFeature[] = Array.isArray(siteContent?.perspectiveFeatures)
    ? siteContent.perspectiveFeatures.filter(
        (f) => f && (f.title.trim() !== "" || f.description.trim() !== "")
      )
    : [];
  const ctaText =
    siteContent?.perspectiveCtaText !== undefined
      ? siteContent.perspectiveCtaText
      : "About Our Approach";
  const ctaLink =
    siteContent?.perspectiveCtaLink !== undefined && siteContent.perspectiveCtaLink.trim() !== ""
      ? siteContent.perspectiveCtaLink
      : "/about";

  const hasVisibleContent = Boolean(
    badge.trim() ||
      heading.trim() ||
      description.trim() ||
      imageUrl.trim() ||
      ctaText.trim() ||
      features.length > 0
  );
  if (!hasVisibleContent) return null;

  return (
    <section className="py-16 lg:py-24 bg-brand-lavender/50 border-b border-brand-gray">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          {/* Left Column: Eye-Care Photograph */}
          <div className="lg:col-span-6 w-full">
            {imageUrl.trim() && (
              <div className="relative mx-auto w-full max-w-xl lg:max-w-none aspect-[4/3] rounded-3xl overflow-hidden shadow-elevated border-4 border-white bg-brand-gray">
                <Image
                  src={imageUrl}
                  alt={imageAlt}
                  fill
                  sizes="(max-width: 1023px) 100vw, 50vw"
                  className="object-cover object-center"
                />
              </div>
            )}
          </div>

          {/* Right Column: Concise Explanatory Storytelling */}
          <div className="lg:col-span-6 space-y-6 text-left">
            {badge.trim() && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-brand-purple/20 text-brand-purple text-xs font-inter font-bold uppercase tracking-wider">
                <Eye className="w-3.5 h-3.5 text-brand-orange" />
                <span>{badge}</span>
              </div>
            )}

            {heading.trim() && (
              <h2 className="font-sora text-3xl sm:text-4xl font-bold text-brand-charcoal tracking-tight leading-snug">
                {heading}
              </h2>
            )}

            {description.trim() && (
              <p className="font-inter text-sm sm:text-base text-brand-secondary leading-relaxed">
                {description}
              </p>
            )}

            {features.length > 0 && (
              <div className="space-y-3 pt-2">
                {features.map((feat, idx) => (
                  <div
                    key={`${feat.title}-${idx}`}
                    className="flex items-start gap-3 bg-white p-3.5 rounded-xl border border-brand-gray/80 shadow-xs"
                  >
                    <CheckCircle2 className="w-5 h-5 text-brand-orange shrink-0 mt-0.5" />
                    <div>
                      {feat.title.trim() && (
                        <h4 className="font-sora text-xs font-bold text-brand-charcoal">
                          {feat.title}
                        </h4>
                      )}
                      {feat.description.trim() && (
                        <p className="font-inter text-xs text-brand-secondary mt-0.5">
                          {feat.description}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {ctaText.trim() && (
              <div className="pt-2">
                <Link
                  href={ctaLink}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-purple hover:bg-brand-deep text-white font-sora text-xs font-bold tracking-wide shadow-purple-glow transition-all"
                >
                  <span>{ctaText}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

import React from "react";
import { Hero } from "@/components/public/hero";
import { TherapyCategories } from "@/components/public/therapy-categories";
import { WhyChooseUs } from "@/components/public/why-choose-us";
import { FeaturedTherapies } from "@/components/public/featured-therapies";
import { MethodologyPerspective } from "@/components/public/methodology-perspective";
import { TeamPreview } from "@/components/public/team-preview";
import { FlagshipProgrammesPreview } from "@/components/public/flagship-programmes-preview";
import { VisitCentre } from "@/components/public/visit-centre";
import { ArticlesPreview } from "@/components/public/articles-preview";
import { FinalCtaBanner } from "@/components/public/final-cta-banner";
import {
  getEffectiveSiteContent,
  getEffectiveOfferings,
  getEffectiveServiceCategories,
  getEffectiveTherapists,
  getEffectiveBlogPosts,
} from "@/lib/server/cms";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [siteContent, offerings, categories, therapists, blogs] = await Promise.all([
    getEffectiveSiteContent(),
    getEffectiveOfferings(false),
    getEffectiveServiceCategories(),
    getEffectiveTherapists(false),
    getEffectiveBlogPosts(false),
  ]);

  return (
    <main className="flex flex-col w-full bg-white">
      {/* 1. Hero */}
      <Hero siteContent={siteContent} />

      {/* 2. Quick Therapy Discovery Rail (Lenskart-style circular photo categories) */}
      <TherapyCategories initialOfferings={offerings} initialCategories={categories} />

      {/* 3. Why Choose Us */}
      <WhyChooseUs />

      {/* 4. Featured Therapies Grid */}
      <FeaturedTherapies initialOfferings={offerings} initialCategories={categories} />

      {/* 5. A Different Perspective (Integrative Vision Therapy Methodology) */}
      <MethodologyPerspective siteContent={siteContent} />

      {/* 6. Meet Our Specialists */}
      <TeamPreview initialTherapists={therapists} />

      {/* 7. Flagship Programmes */}
      <FlagshipProgrammesPreview initialOfferings={offerings} siteContent={siteContent} />

      {/* 8. Visit Our Centre in Pondicherry */}
      <VisitCentre siteContent={siteContent} />

      {/* 11. Educational Eye-Care Journal */}
      <ArticlesPreview initialBlogs={blogs} />

      {/* 12. Final Call to Action Banner */}
      <FinalCtaBanner />
    </main>
  );
}

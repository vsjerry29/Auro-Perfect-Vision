import React from "react";
import { getEffectiveOfferings, getEffectiveServiceCategories } from "@/lib/server/cms";
import { TherapiesCatalogueView } from "@/components/therapies/therapies-catalogue-view";

export const dynamic = "force-dynamic";

export default async function TherapiesCataloguePage() {
  const [publishedOfferings, allCategories] = await Promise.all([
    getEffectiveOfferings(false), // strictly published only
    getEffectiveServiceCategories(),
  ]);

  return (
    <TherapiesCatalogueView
      initialOfferings={publishedOfferings}
      initialCategories={allCategories}
    />
  );
}

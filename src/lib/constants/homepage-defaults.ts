import type { PerspectiveFeature, SiteContent } from "@/lib/types";

export const DEFAULT_PERSPECTIVE_FEATURES: PerspectiveFeature[] = [
  {
    title: "Ciliary Relaxation & Palming",
    description:
      "Releasing deep optical tension and chronic spasm caused by prolonged near-point screen focus.",
  },
  {
    title: "Central Fixation & Saccadic Shifting",
    description:
      "Retraining the macula to see finest detail at the center of sight without straining.",
  },
  {
    title: "Natural Light & Photobiomodulation",
    description:
      "Harnessing morning sunning rituals and therapeutic light frequencies for cellular ATP synthesis.",
  },
];

export const DEFAULT_PERSPECTIVE_CONTENT: Pick<
  SiteContent,
  | "perspectiveVisible"
  | "perspectiveBadge"
  | "perspectiveHeading"
  | "perspectiveDescription"
  | "perspectiveImageUrl"
  | "perspectiveImageAlt"
  | "perspectiveFeatures"
  | "perspectiveCtaText"
  | "perspectiveCtaLink"
> = {
  perspectiveVisible: true,
  perspectiveBadge: "Integral Vision Philosophy",
  perspectiveHeading: "A Different Perspective on Eye Care & Clarity",
  perspectiveDescription:
    "Traditional eye-care often treats blur merely with stronger static lenses. At Auro Perfect Vision, we recognize the eye as a living organ powered by dynamic extraocular muscles and cognitive focus.",
  perspectiveImageUrl: "/images/methodology-eye-care.webp",
  perspectiveImageAlt: "A Different Perspective on Eye Care & Clarity",
  perspectiveFeatures: DEFAULT_PERSPECTIVE_FEATURES,
  perspectiveCtaText: "About Our Approach",
  perspectiveCtaLink: "/about",
};

export const FEATURED_SERVICE_KEYS: Array<keyof SiteContent> = [
  "featuredServiceVisible",
  "featuredServiceId",
  "featuredServiceBadge",
  "featuredServiceHeading",
  "featuredServiceDescription",
  "featuredServiceImageUrl",
  "featuredServiceImageAlt",
  "featuredServiceLocation",
  "featuredServiceHighlights",
  "featuredServicePrimaryLabel",
  "featuredServicePrimaryLink",
  "featuredServiceSecondaryLabel",
  "featuredServiceSecondaryLink",
];

export const PERSPECTIVE_KEYS: Array<keyof SiteContent> = [
  "perspectiveVisible",
  "perspectiveBadge",
  "perspectiveHeading",
  "perspectiveDescription",
  "perspectiveImageUrl",
  "perspectiveImageAlt",
  "perspectiveFeatures",
  "perspectiveCtaText",
  "perspectiveCtaLink",
];

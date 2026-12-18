import fs from "fs";
import path from "path";
import {
  Offering,
  Therapist,
  BlogPost,
  RecurringScheduleDay,
  LeaveException,
  IntakeTemplate,
  Booking,
  Programme,
  MediaAsset,
  CmsRevision,
  AuditLogEntry,
  HeroCarouselSlide,
  SiteContent,
  ServiceCategory,
} from "@/lib/types";
import {
  INITIAL_OFFERINGS,
  INITIAL_THERAPISTS,
  DEFAULT_WEEKLY_SCHEDULE,
  INITIAL_LEAVE_EXCEPTIONS,
  INITIAL_INTAKE_TEMPLATES,
  INITIAL_BOOKINGS,
  INITIAL_BLOGS,
  DEFAULT_HERO_CAROUSEL_SLIDES,
} from "@/lib/demo-data";

import { isMySQLConfigured, query, execute } from "./mysql";
import { initMySQLSchema } from "./mysql-schema";
import { isTestMode } from "./storage-engine";
import { DEFAULT_PERSPECTIVE_CONTENT } from "@/lib/constants/homepage-defaults";
import * as db from "./mysql-db";

export const UNCATEGORIZED_CATEGORY_ID = "cat-uncategorized";
export const UNCATEGORIZED_CATEGORY_NAME = "Uncategorized";
export const UNCATEGORIZED_CATEGORY_SLUG = "uncategorized";

export function isUncategorizedCategory(cat?: Partial<ServiceCategory> | string | null): boolean {
  if (!cat) return false;
  if (typeof cat === "string") {
    return cat.trim().toLowerCase() === "uncategorized";
  }
  return (
    cat.id === UNCATEGORIZED_CATEGORY_ID ||
    (cat.slug || "").trim().toLowerCase() === UNCATEGORIZED_CATEGORY_SLUG ||
    (cat.name || "").trim().toLowerCase() === "uncategorized"
  );
}

const globalCategoriesForCms = globalThis as typeof globalThis & {
  __apvServiceCategories?: ServiceCategory[];
};

export function getMemoryServiceCategories(): ServiceCategory[] {
  if (!globalCategoriesForCms.__apvServiceCategories) {
    globalCategoriesForCms.__apvServiceCategories = [];
  }
  if (!globalCategoriesForCms.__apvServiceCategories.some((c) => isUncategorizedCategory(c))) {
    globalCategoriesForCms.__apvServiceCategories.push({
      id: UNCATEGORIZED_CATEGORY_ID,
      name: UNCATEGORIZED_CATEGORY_NAME,
      slug: UNCATEGORIZED_CATEGORY_SLUG,
      sortOrder: 999,
    });
  }
  return globalCategoriesForCms.__apvServiceCategories;
}

export async function ensureUncategorizedCategory(): Promise<ServiceCategory> {
  if (isMySQLConfigured()) {
    await initMySQLSchema();
    const existing = await query<any>(
      "SELECT id, name, slug, sort_order, created_at, updated_at FROM service_categories WHERE LOWER(name) = 'uncategorized' OR slug = 'uncategorized' OR id = ? LIMIT 1",
      [UNCATEGORIZED_CATEGORY_ID]
    );
    if (existing.length > 0) {
      const r = existing[0];
      return {
        id: r.id,
        name: r.name,
        slug: r.slug,
        sortOrder: Number(r.sort_order) || 0,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : undefined,
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : undefined,
      };
    }
    const maxOrderRows = await query<any>("SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM service_categories");
    const nextOrder = Number(maxOrderRows[0]?.max_order ?? -1) + 1;
    await execute(
      "INSERT IGNORE INTO service_categories (id, name, slug, sort_order) VALUES (?, ?, ?, ?)",
      [UNCATEGORIZED_CATEGORY_ID, UNCATEGORIZED_CATEGORY_NAME, UNCATEGORIZED_CATEGORY_SLUG, nextOrder]
    );
    return {
      id: UNCATEGORIZED_CATEGORY_ID,
      name: UNCATEGORIZED_CATEGORY_NAME,
      slug: UNCATEGORIZED_CATEGORY_SLUG,
      sortOrder: nextOrder,
    };
  }
  const mem = getMemoryServiceCategories();
  return mem.find((c) => isUncategorizedCategory(c))!;
}

export async function getEffectiveServiceCategories(): Promise<ServiceCategory[]> {
  if (isMySQLConfigured()) {
    try {
      await ensureUncategorizedCategory();
      const rows = await query<any>(
        "SELECT id, name, slug, sort_order, created_at, updated_at FROM service_categories ORDER BY sort_order ASC, name ASC"
      );
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        sortOrder: Number(r.sort_order) || 0,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : undefined,
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : undefined,
      }));
    } catch (err: any) {
      console.warn("[getEffectiveServiceCategories MySQL Notice]:", err.message);
      if (process.env.NODE_ENV === "production") {
        return [];
      }
    }
  }
  return [...getMemoryServiceCategories()].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)
  );
}

const globalForCms = globalThis as unknown as {
  __apvCmsMemoryStore?: Map<string, any>;
};
const cmsMemoryStore: Map<string, any> =
  globalForCms.__apvCmsMemoryStore || (globalForCms.__apvCmsMemoryStore = new Map());

async function syncCmsToMySQL(filename: string, data: any): Promise<void> {
  if (!isMySQLConfigured()) return;
  try {
    if (filename === "site_content.json") {
      await db.dbSaveSiteContent(data);
    } else if (filename === "offerings.json" && Array.isArray(data)) {
      for (const item of data) {
        await db.dbSaveOffering(item);
      }
    } else if (filename === "therapists.json" && Array.isArray(data)) {
      for (const item of data) {
        await db.dbSaveTherapist(item);
      }
    } else if (filename === "blog_posts.json" && Array.isArray(data)) {
      for (const item of data) {
        await db.dbSaveBlogPost(item);
      }
    } else if (filename === "audit_logs.json" && Array.isArray(data)) {
      const latest = data[data.length - 1];
      if (latest) {
        await db.dbLogAuditEvent(latest);
      }
    } else if (filename === "media_assets.json" && Array.isArray(data)) {
      const latest = data[0];
      if (latest) {
        await db.dbSaveMediaAsset(latest);
      }
    } else if (filename === "bookings.json" && Array.isArray(data)) {
      for (const item of data) {
        await db.dbSaveBooking(item);
      }
    } else if (filename === "programmes.json" && Array.isArray(data)) {
      for (const item of data) {
        await db.dbSaveProgramme(item);
      }
    }
  } catch (err: any) {
    console.warn(`[MySQL CMS Sync Notice (${filename})]:`, err.message);
  }
}

function readJsonFile<T>(filename: string, defaultData: T): T {
  if (cmsMemoryStore.has(filename)) {
    return cmsMemoryStore.get(filename);
  }

  try {
    const filePath = path.join(process.cwd(), "data", "cms", filename);
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(raw);
      cmsMemoryStore.set(filename, parsed);
      return parsed;
    }
  } catch (err) {
    // Non-fatal read failure, fallback to defaultData
  }

  cmsMemoryStore.set(filename, defaultData);
  return defaultData;
}

function writeJsonFile<T>(filename: string, data: T): void {
  cmsMemoryStore.set(filename, data);

  if (isMySQLConfigured()) {
    syncCmsToMySQL(filename, data).catch(() => {});
    return;
  }

  if (isTestMode()) {
    return;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "DATABASE_NOT_CONFIGURED: Hostinger MySQL is not connected. " +
        "Please configure DB_HOST, DB_NAME, DB_USER, and DB_PASSWORD (or DATABASE_URL) to save changes."
    );
  }
}

export { DEFAULT_HERO_CAROUSEL_SLIDES };
export type { SiteContent };

const DEFAULT_SITE_CONTENT: SiteContent = {
  heroHeadline: "Auro Perfect Vision\nCentre for Integral Vision",
  heroSubtitle:
    "Experience comprehensive eye care, personalised vision therapy, myopia management, specialty contact lenses and holistic eye wellness at Auro Perfect Vision (APV), Pondicherry.",
  heroImageUrl:
    "https://images.unsplash.com/photo-1545205597-3d9d02c29597?auto=format&fit=crop&w=1200&q=80",
  heroCarouselSlides: DEFAULT_HERO_CAROUSEL_SLIDES,
  primaryCtaText: "Book an Appointment",
  primaryCtaLink: "/book",
  heroCtaLabel: "Book an Appointment",
  heroSecondaryCtaLabel: "Explore Therapies",
  secondaryCtaLink: "/therapies",
  aboutHeading: "Comprehensive, integral vision care in Pondicherry.",
  aboutSummary:
    "Auro Perfect Vision (APV) combines clinical eye care, personalised vision therapy, myopia management, specialty contact lenses, and holistic eye wellness for children and adults in Pondicherry.",
  phone: "+91 94897 63451",
  contactPhone: "+91 94897 63451",
  contactPhoneSecondary: "",
  contactWhatsApp: "",
  email: "auroperfectvision@gmail.com",
  contactEmail: "auroperfectvision@gmail.com",
  address: "Tresor Nursing Home, 9, St Louis St, White Town, Puducherry – 605001, India.",
  physicalAddress: "Tresor Nursing Home, 9, St Louis St, White Town, Puducherry – 605001, India.",
  whatsappLink: "",
  openingHours: "Monday - Saturday: 10:30 AM - 8:30 PM IST (Closed Sundays)",
  ...DEFAULT_PERSPECTIVE_CONTENT,
  updatedAt: new Date().toISOString(),
};

// ==================== OFFERINGS ====================

export function getAllOfferings(includeDrafts = true): Offering[] {
  const offerings = readJsonFile<Offering[]>("offerings.json", INITIAL_OFFERINGS);
  if (includeDrafts) return offerings;
  return offerings.filter((o) => o.isPublished);
}

export function getOfferingBySlug(slug: string): Offering | undefined {
  const offerings = getAllOfferings(true);
  const found = offerings.find((o) => o.slug === slug);
  if (found) return found;

  // Resilient slug aliases for legacy/descriptive links
  const slugAliases: Record<string, string> = {
    "eye-yoga-children-adults": "eye-yoga",
    "vision-stress-relief-therapy": "vision-stress-relief",
    "dry-eye-photobiomodulation": "dry-eye-red-light-therapy",
    "residential-retreat": "retreat-holistic-vision-awakening",
  };

  const targetSlug = slugAliases[slug];
  if (targetSlug) {
    return offerings.find((o) => o.slug === targetSlug);
  }
  return undefined;
}

export function saveOffering(offeringData: Partial<Offering> & { title: string }): Offering {
  const offerings = getAllOfferings(true);
  const now = new Date().toISOString();

  if (offeringData.id) {
    // Update existing
    const idx = offerings.findIndex((o) => o.id === offeringData.id);
    if (idx >= 0) {
      const existing = offerings[idx];
      const updated: Offering = {
        ...existing,
        ...offeringData,
      };
      offerings[idx] = updated;
      writeJsonFile("offerings.json", offerings);
      return updated;
    }
  }

  // Create new
  const id = `off-${Date.now()}`;
  const baseSlug = offeringData.slug || offeringData.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  let slug = baseSlug;
  let counter = 1;
  while (offerings.some((o) => o.slug === slug)) {
    slug = `${baseSlug}-${counter++}`;
  }

  const newOffering: Offering = {
    id,
    slug,
    title: offeringData.title,
    category: offeringData.category || UNCATEGORIZED_CATEGORY_NAME,
    shortDescription: offeringData.shortDescription || "",
    fullDescription: offeringData.fullDescription || offeringData.shortDescription || "",
    durationMinutes: offeringData.durationMinutes || 60,
    format: offeringData.format || "individual",
    delivery: offeringData.delivery || "onsite",
    price: offeringData.price || { inr: 2000, usd: 40, taxInclusive: true },
    assignedTherapistIds: offeringData.assignedTherapistIds || ["therapist-1"],
    maxCapacity: offeringData.maxCapacity || 1,
    isFlagshipProgramme: Boolean(offeringData.isFlagshipProgramme),
    featured: Boolean(offeringData.featured),
    suitableFor: offeringData.suitableFor || ["General eye strain relief"],
    whatToExpect: offeringData.whatToExpect || ["Guided ocular relaxation"],
    programmeSyllabus: offeringData.programmeSyllabus || [],
    imageUrl:
      offeringData.imageUrl ||
      "https://images.unsplash.com/photo-1545205597-3d9d02c29597?auto=format&fit=crop&w=1200&q=80",
    isPublished: offeringData.isPublished !== undefined ? offeringData.isPublished : false,
  };

  offerings.push(newOffering);
  writeJsonFile("offerings.json", offerings);
  return newOffering;
}

export function duplicateOffering(id: string): Offering | null {
  const offerings = getAllOfferings(true);
  const target = offerings.find((o) => o.id === id);
  if (!target) return null;

  const duplicated = {
    ...target,
    id: `off-${Date.now()}`,
    title: `${target.title} (Draft Copy)`,
    slug: `${target.slug}-copy-${Date.now().toString().slice(-4)}`,
    isPublished: false, // duplicates start as draft
    featured: false,
  };

  offerings.push(duplicated);
  writeJsonFile("offerings.json", offerings);
  return duplicated;
}

export function deleteOffering(id: string): boolean {
  const offerings = getAllOfferings(true);
  const filtered = offerings.filter((o) => o.id !== id);
  if (filtered.length !== offerings.length) {
    writeJsonFile("offerings.json", filtered);
    return true;
  }
  return false;
}

// ==================== THERAPISTS ====================

export function getAllTherapists(includeUnpublished = true): Therapist[] {
  const therapists = readJsonFile<Therapist[]>("therapists.json", INITIAL_THERAPISTS);
  if (includeUnpublished) return therapists;
  return therapists.filter((t) => t.isPublished && !t.isArchived);
}

export function getTherapistById(id: string): Therapist | undefined {
  const therapists = getAllTherapists(true);
  return therapists.find((t) => t.id === id);
}

export function saveTherapist(therapistData: Partial<Therapist> & { displayName: string }): Therapist {
  const therapists = getAllTherapists(true);

  if (therapistData.id) {
    const idx = therapists.findIndex((t) => t.id === therapistData.id);
    if (idx >= 0) {
      const updated: Therapist = {
        ...therapists[idx],
        ...therapistData,
      };
      therapists[idx] = updated;
      writeJsonFile("therapists.json", therapists);
      return updated;
    }
  }

  const id = therapistData.id || `therapist-${Date.now()}`;
  const slug = therapistData.slug || therapistData.displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  const newTherapist: Therapist = {
    id,
    slug,
    displayName: therapistData.displayName,
    roleTitle: therapistData.roleTitle || "Vision Wellness Guide",
    bio: therapistData.bio || "",
    specialties: therapistData.specialties || ["Eye Yoga"],
    qualifications: therapistData.qualifications || "Holistic Vision Specialist",
    photoUrl:
      therapistData.photoUrl ||
      "https://images.unsplash.com/photo-1594824813583-8a07f7b243b6?auto=format&fit=crop&w=800&q=80",
    assignedOfferingIds: therapistData.assignedOfferingIds || [],
    email: therapistData.email || "practitioner@auroperfectvision.com",
    phone: therapistData.phone || "+91 98765 43210",
    isPublished: therapistData.isPublished !== undefined ? therapistData.isPublished : true,
  };

  therapists.push(newTherapist);
  writeJsonFile("therapists.json", therapists);
  return newTherapist;
}

export function getTherapistUpcomingBookings(therapistId: string): Booking[] {
  const bookings = getAllBookings();
  const today = new Date().toISOString().split("T")[0];
  return bookings.filter(
    (b) =>
      b.therapistId === therapistId &&
      b.status !== "cancelled" &&
      b.date >= today
  );
}

export function reassignTherapistBookings(
  fromTherapistId: string,
  toTherapistId: string
): { count: number } {
  const targetTherapist = getTherapistById(toTherapistId);
  if (!targetTherapist) {
    throw new Error("Target therapist not found for reassignment.");
  }

  const bookings = getAllBookings();
  const today = new Date().toISOString().split("T")[0];
  let reassignedCount = 0;

  for (const b of bookings) {
    if (b.therapistId === fromTherapistId && b.status !== "cancelled" && b.date >= today) {
      b.therapistId = targetTherapist.id;
      b.therapistName = targetTherapist.displayName;
      reassignedCount++;
    }
  }

  if (reassignedCount > 0) {
    writeJsonFile("bookings.json", bookings);
  }

  return { count: reassignedCount };
}

export function archiveTherapist(
  therapistId: string,
  options?: { force?: boolean; reassignToTherapistId?: string }
): {
  success: boolean;
  blockedByBookings?: boolean;
  upcomingCount?: number;
  upcomingBookings?: Booking[];
  therapist?: Therapist;
  message?: string;
} {
  const therapists = getAllTherapists(true);
  const idx = therapists.findIndex((t) => t.id === therapistId);
  if (idx < 0) {
    return { success: false, message: "Therapist not found" };
  }

  const upcoming = getTherapistUpcomingBookings(therapistId);

  // If therapist has active future appointments, prevent accidental removal
  if (upcoming.length > 0 && !options?.force && !options?.reassignToTherapistId) {
    return {
      success: false,
      blockedByBookings: true,
      upcomingCount: upcoming.length,
      upcomingBookings: upcoming,
      message: `Therapist has ${upcoming.length} upcoming appointments. Please reassign or cancel them before archiving.`,
    };
  }

  // If reassign requested
  if (options?.reassignToTherapistId) {
    reassignTherapistBookings(therapistId, options.reassignToTherapistId);
  }

  // Safe soft-archive: preserve historical records, mark archived and unpublish from public site
  const updated: Therapist = {
    ...therapists[idx],
    isArchived: true,
    status: "archived",
    isPublished: false,
  };
  therapists[idx] = updated;
  writeJsonFile("therapists.json", therapists);

  return { success: true, therapist: updated };
}

export function reactivateTherapist(therapistId: string): {
  success: boolean;
  therapist?: Therapist;
  message?: string;
} {
  const therapists = getAllTherapists(true);
  const idx = therapists.findIndex((t) => t.id === therapistId);
  if (idx < 0) {
    return { success: false, message: "Therapist not found" };
  }

  const updated: Therapist = {
    ...therapists[idx],
    isArchived: false,
    status: "active",
    isPublished: true,
  };
  therapists[idx] = updated;
  writeJsonFile("therapists.json", therapists);

  return { success: true, therapist: updated };
}

// ==================== BLOGS ====================

export function getAllBlogPosts(includeDrafts = true): BlogPost[] {
  const blogs = readJsonFile<BlogPost[]>("blog_posts.json", INITIAL_BLOGS);
  if (includeDrafts) return blogs;
  return blogs.filter((b) => b.isPublished);
}

export function getBlogPostBySlug(slug: string): BlogPost | undefined {
  const blogs = getAllBlogPosts(true);
  return blogs.find((b) => b.slug === slug);
}

export function saveBlogPost(postData: Partial<BlogPost> & { title: string }): BlogPost {
  const blogs = getAllBlogPosts(true);

  if (postData.id) {
    const idx = blogs.findIndex((b) => b.id === postData.id);
    if (idx >= 0) {
      const updated: BlogPost = {
        ...blogs[idx],
        ...postData,
      };
      blogs[idx] = updated;
      writeJsonFile("blog_posts.json", blogs);
      return updated;
    }
  }

  const id = `blog-${Date.now()}`;
  const baseSlug = postData.slug || postData.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  let slug = baseSlug;
  let counter = 1;
  while (blogs.some((b) => b.slug === slug)) {
    slug = `${baseSlug}-${counter++}`;
  }

  const newPost: BlogPost = {
    id,
    slug,
    title: postData.title,
    excerpt: postData.excerpt || "",
    content: postData.content || "",
    category: postData.category || "Ocular Wellness",
    readTime: postData.readTime || "5 min read",
    publishedDate: postData.publishedDate || "November 2026",
    authorName: postData.authorName || "Auro Perfect Vision Team",
    coverImage:
      postData.coverImage ||
      "https://images.unsplash.com/photo-1516549655169-df83a0774514?auto=format&fit=crop&w=1200&q=80",
    isPublished: postData.isPublished !== undefined ? postData.isPublished : false,
  };

  blogs.push(newPost);
  writeJsonFile("blog_posts.json", blogs);
  return newPost;
}

// ==================== SITE CONTENT ====================

export function getSiteContent(): SiteContent {
  const raw = readJsonFile<SiteContent>("site_content.json", DEFAULT_SITE_CONTENT);
  if (raw.primaryCtaLink === "/therapies") {
    return { ...raw, primaryCtaLink: "/book" };
  }
  return raw;
}

export async function getEffectiveSiteContent(strict = false): Promise<SiteContent> {
  if (isMySQLConfigured()) {
    try {
      const dbContent = await db.dbGetSiteContent();
      if (dbContent) {
        const rawDbHeadline = dbContent.heroHeadline?.trim();
        const isLegacyHeadline =
          !rawDbHeadline ||
          rawDbHeadline === "See Better. Live Brighter." ||
          rawDbHeadline.replace(/\s+/g, " ").toLowerCase() ===
            "auro perfect vision centre for integral vision";
        const normalizedHeadline = isLegacyHeadline
          ? DEFAULT_SITE_CONTENT.heroHeadline
          : rawDbHeadline.replace(/\bAURO Perfect Vision\b/g, "Auro Perfect Vision");
        const normalizedHours =
          !dbContent.openingHours ||
          (dbContent.openingHours.includes("9:00 AM") && dbContent.openingHours.includes("5:30 PM"))
            ? DEFAULT_SITE_CONTENT.openingHours
            : dbContent.openingHours;
        const merged: SiteContent = {
          ...DEFAULT_SITE_CONTENT,
          ...dbContent,
          heroHeadline: normalizedHeadline,
          openingHours: normalizedHours,
          primaryCtaLink:
            !dbContent.primaryCtaLink || dbContent.primaryCtaLink === "/therapies"
              ? "/book"
              : dbContent.primaryCtaLink,
        };
        cmsMemoryStore.set("site_content.json", merged);
        return merged;
      }
    } catch (err: any) {
      if (strict) {
        throw new Error(`DATABASE_READ_FAILED: ${err.message}`);
      }
      console.warn("[getEffectiveSiteContent MySQL Notice]:", err.message);
    }
  }
  return getSiteContent();
}

export async function getEffectiveOfferings(includeDrafts = true): Promise<Offering[]> {
  if (isMySQLConfigured()) {
    try {
      const dbOfferings = await db.dbGetAllOfferings(includeDrafts);
      if (includeDrafts) {
        cmsMemoryStore.set("offerings.json", dbOfferings);
      }
      return dbOfferings;
    } catch (err: any) {
      console.warn("[getEffectiveOfferings MySQL Notice]:", err.message);
      return [];
    }
  }
  return getAllOfferings(includeDrafts);
}

export async function getEffectiveOfferingBySlug(slug: string): Promise<Offering | undefined> {
  if (isMySQLConfigured()) {
    try {
      const direct = await db.dbGetOfferingBySlug(slug);
      if (direct) return direct;
      const slugAliases: Record<string, string> = {
        "eye-yoga-children-adults": "eye-yoga",
        "vision-stress-relief-therapy": "vision-stress-relief",
        "dry-eye-photobiomodulation": "dry-eye-red-light-therapy",
        "residential-retreat": "retreat-holistic-vision-awakening",
      };
      if (slugAliases[slug]) {
        const aliased = await db.dbGetOfferingBySlug(slugAliases[slug]);
        if (aliased) return aliased;
      }
      return undefined;
    } catch (err: any) {
      console.warn("[getEffectiveOfferingBySlug MySQL Notice]:", err.message);
      return undefined;
    }
  }
  return getOfferingBySlug(slug);
}

export async function getEffectiveOfferingById(id: string): Promise<Offering | undefined> {
  if (isMySQLConfigured()) {
    try {
      const direct = await db.dbGetOfferingById(id);
      return direct || undefined;
    } catch (err: any) {
      console.warn("[getEffectiveOfferingById MySQL Notice]:", err.message);
      return undefined;
    }
  }
  return getAllOfferings(true).find((o) => o.id === id);
}

export async function getEffectiveTherapists(includeUnpublished = true): Promise<Therapist[]> {
  if (isMySQLConfigured()) {
    try {
      const dbTherapists = await db.dbGetAllTherapists(includeUnpublished);
      if (dbTherapists.length > 0) {
        if (includeUnpublished) {
          cmsMemoryStore.set("therapists.json", dbTherapists);
        }
        return dbTherapists;
      }
    } catch (err: any) {
      console.warn("[getEffectiveTherapists MySQL Notice]:", err.message);
    }
  }
  return getAllTherapists(includeUnpublished);
}

export async function getEffectiveTherapistById(id: string): Promise<Therapist | undefined> {
  if (isMySQLConfigured()) {
    try {
      const direct = await db.dbGetTherapistById(id);
      if (direct) return direct;
    } catch (err: any) {
      console.warn("[getEffectiveTherapistById MySQL Notice]:", err.message);
    }
  }
  return getTherapistById(id);
}

export async function getEffectiveBookings(): Promise<Booking[]> {
  if (isMySQLConfigured()) {
    try {
      const dbBookings = await db.dbGetAllBookings();
      cmsMemoryStore.set("bookings.json", dbBookings);
      return dbBookings;
    } catch (err: any) {
      console.warn("[getEffectiveBookings MySQL Notice]:", err.message);
    }
  }
  return getAllBookings();
}

export async function getEffectiveBookingByRef(ref: string): Promise<Booking | undefined> {
  if (isMySQLConfigured()) {
    try {
      const found = await db.dbGetBookingByRef(ref);
      if (found) return found;
    } catch (err: any) {
      console.warn("[getEffectiveBookingByRef MySQL Notice]:", err.message);
    }
  }
  return getBookingByRef(ref);
}

export function saveSiteContent(data: Partial<SiteContent>): SiteContent {
  const current = getSiteContent();
  const updated: SiteContent = {
    ...current,
    ...data,
    updatedAt: new Date().toISOString(),
  };
  writeJsonFile("site_content.json", updated);
  return updated;
}

// ==================== INTAKE TEMPLATES ====================

export function getIntakeTemplates(): IntakeTemplate[] {
  return readJsonFile<IntakeTemplate[]>("intake_templates.json", INITIAL_INTAKE_TEMPLATES);
}

export function getIntakeTemplateForOffering(offeringId: string): IntakeTemplate {
  const templates = getIntakeTemplates();
  const found = templates.find((t) => t.offeringId === offeringId);
  if (found) return found;

  return {
    id: `tpl-${offeringId}`,
    offeringId,
    version: 1,
    isPublished: true,
    fields: [
      {
        id: "f-std-1",
        fieldKey: "client_age",
        label: "Age of Participant",
        fieldType: "number",
        placeholder: "e.g. 28",
        isRequired: true,
        displayOrder: 1,
      },
      {
        id: "f-std-2",
        fieldKey: "primary_eye_concern",
        label: "Primary Vision Concern or Eye Condition",
        fieldType: "select",
        options: [
          "Screen Strain & Digital Fatigue",
          "Dry, Gritty or Burning Eyes",
          "General Vision Wellness & Relaxation",
          "Other",
        ],
        isRequired: true,
        displayOrder: 2,
      },
      {
        id: "f-std-3",
        fieldKey: "medical_history_notes",
        label: "Any eye surgery, trauma, or specific practitioner notes?",
        fieldType: "textarea",
        placeholder: "e.g. Contact lens user, no prior surgeries",
        isRequired: false,
        displayOrder: 3,
      },
    ],
  };
}

export function saveIntakeTemplate(offeringId: string, fields: any[]): IntakeTemplate {
  const templates = getIntakeTemplates();
  const idx = templates.findIndex((t) => t.offeringId === offeringId);
  if (idx >= 0) {
    const updated: IntakeTemplate = {
      ...templates[idx],
      version: templates[idx].version + 1,
      fields,
    };
    templates[idx] = updated;
    writeJsonFile("intake_templates.json", templates);
    return updated;
  }

  const newTemplate: IntakeTemplate = {
    id: `tpl-${Date.now()}`,
    offeringId,
    version: 1,
    isPublished: true,
    fields,
  };
  templates.push(newTemplate);
  writeJsonFile("intake_templates.json", templates);
  return newTemplate;
}

// ==================== BOOKINGS ====================

export function getAllBookings(): Booking[] {
  return readJsonFile<Booking[]>("bookings.json", INITIAL_BOOKINGS);
}

export function getBookingByRef(ref: string): Booking | undefined {
  const bookings = getAllBookings();
  return bookings.find((b) => b.bookingReference.toLowerCase() === ref.toLowerCase());
}

export function saveBooking(booking: Booking): Booking {
  const bookings = getAllBookings();
  const idx = bookings.findIndex((b) => b.id === booking.id);
  if (idx >= 0) {
    bookings[idx] = booking;
  } else {
    bookings.unshift(booking);
  }
  writeJsonFile("bookings.json", bookings);
  return booking;
}

export function approveBooking(bookingId: string, _staffName?: string): Booking | null {
  const bookings = getAllBookings();
  const idx = bookings.findIndex((b) => b.id === bookingId);
  if (idx < 0) return null;

  const target = bookings[idx];
  const updated: Booking = {
    ...target,
    status: "confirmed",
  };

  bookings[idx] = updated;
  writeJsonFile("bookings.json", bookings);
  return updated;
}

export function rejectBooking(bookingId: string, _reason?: string, _staffName?: string): Booking | null {
  const bookings = getAllBookings();
  const idx = bookings.findIndex((b) => b.id === bookingId);
  if (idx < 0) return null;

  const target = bookings[idx];
  const updated: Booking = {
    ...target,
    status: "cancelled",
  };

  bookings[idx] = updated;
  writeJsonFile("bookings.json", bookings);
  return updated;
}

export function markBookingPaid(bookingId: string, confirmedByStaffName: string): Booking | null {
  const bookings = getAllBookings();
  const idx = bookings.findIndex((b) => b.id === bookingId);
  if (idx < 0) return null;

  const target = bookings[idx];
  const seqNumber = (bookings.length + 1).toString().padStart(4, "0");
  const invoiceNumber = target.invoiceNumber || `APV-2026-${seqNumber}`;

  // Preserve existing booking status (e.g. pending_approval remains pending_approval)
  const updated: Booking = {
    ...target,
    status: target.status,
    paymentStatus: "offline_confirmed",
    offlineConfirmedByStaff: confirmedByStaffName,
    offlineConfirmedAt: new Date().toISOString(),
    invoiceIssued: true,
    invoiceNumber,
  };

  bookings[idx] = updated;
  writeJsonFile("bookings.json", bookings);
  return updated;
}

// ==================== THERAPIST SCHEDULE & LEAVE ====================

export function getWeeklySchedule(): RecurringScheduleDay[] {
  return readJsonFile<RecurringScheduleDay[]>("weekly_schedule.json", DEFAULT_WEEKLY_SCHEDULE);
}

export function saveWeeklySchedule(schedule: RecurringScheduleDay[]): void {
  writeJsonFile("weekly_schedule.json", schedule);
}

export function getLeaveExceptions(): LeaveException[] {
  return readJsonFile<LeaveException[]>("leave_exceptions.json", INITIAL_LEAVE_EXCEPTIONS);
}

export function addLeaveException(date: string, reason: string, therapistId = "therapist-1"): LeaveException {
  const leaves = getLeaveExceptions();
  const newLeave: LeaveException = {
    id: `leave-${Date.now()}`,
    therapistId,
    date,
    reason: reason || "Scheduled Leave",
    allDay: true,
  };
  leaves.push(newLeave);
  writeJsonFile("leave_exceptions.json", leaves);
  return newLeave;
}

export function removeLeaveException(id: string): void {
  const leaves = getLeaveExceptions();
  const filtered = leaves.filter((l) => l.id !== id);
  writeJsonFile("leave_exceptions.json", filtered);
}

// ==================== PROGRAMMES (Flagship Multi-Day Retreats) ====================

const INITIAL_PROGRAMMES: Programme[] = [
  {
    id: "prog-1",
    slug: "pondicherry-7-day-mindful-vision-immersion",
    title: "7-Day Mindful Vision Immersion Retreat",
    shortDescription:
      "A transformative residential retreat in Pondicherry. Daily Bates method sessions, ocular photobiomodulation, conscious breathing, and digital detox.",
    fullDescription:
      "Immerse yourself in seven days of focused ocular restoration at our Pondicherry centre. This comprehensive programme is designed for individuals seeking to cultivate sustainable vision habits, dissolve chronic screen fatigue, and establish lifelong natural eye care practices under dedicated specialist guidance.",
    durationLabel: "7 Days / 6 Nights",
    durationDays: 7,
    dailySessionMinutes: 180,
    format: "group",
    delivery: "onsite",
    priceINR: 28000,
    priceUSD: 420,
    leadFacilitatorIds: ["therapist-1", "therapist-2"],
    location: "Tresor Nursing Home, 9, St Louis St, White Town, Puducherry – 605001, India.",
    maxCapacity: 12,
    imageUrl:
      "https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=1200&q=80",
    itinerary: [
      { day: 1, title: "Arrival & Individual Ocular Assessment", description: "Orientation, baseline eye ease evaluation, and evening conscious relaxation circle." },
      { day: 2, title: "Foundations of Palming & Shifting", description: "Deep dive into Bates palming techniques, saccadic movement, and natural blinking rhythm." },
      { day: 3, title: "Photobiomodulation & Sunning Rituals", description: "Controlled solar exposure, full-spectrum daylight therapy, and contrast baths." },
      { day: 4, title: "Peripheral Vision & Outdoor Practice", description: "Mindful distance walking meditation expanding visual fields and reducing central retinal fixation strain." },
      { day: 5, title: "Digital Fatigue Reversal & Breathwork", description: "Pranayama for ocular microcirculation, screen ergonomics, and blue light recovery." },
      { day: 6, title: "Movement, Accommodation & Near-Far Shifting", description: "Dynamic eye yoga drills, fusion charts, and relaxed accommodation games." },
      { day: 7, title: "Home Practice Blueprint & Closing Circle", description: "Personalized home routine design, follow-up schedule, and certificate of completion." },
    ],
    inclusions: [
      "7 Days / 6 Nights curated Pondicherry retreat accommodation",
      "All daily nourishing, eye-healthy meals and herbal infusions",
      "Daily 3-hour guided clinical eye yoga & therapy workshops",
      "Full photobiomodulation sessions and sunning practice",
      "Personalized Home Vision Practice Kit & manual",
      "1-on-1 progress reviews with Dr. Ananya Sen and specialists",
    ],
    preparationGuidelines: [
      "Bring current glasses and recent prescription records",
      "Comfortable loose clothing suitable for gentle floor yoga",
      "Hat and water bottle for morning forest walking sessions",
      "Commitment to digital device reduction during retreat hours",
    ],
    cohorts: [
      {
        id: "cohort-nov-2026",
        title: "Late Autumn Cohort (Nov 2026)",
        startDate: "2026-11-24",
        endDate: "2026-11-30",
        maxCapacity: 12,
        enrolledCount: 8,
        status: "upcoming",
      },
      {
        id: "cohort-dec-2026",
        title: "Solstice Immersive Cohort (Dec 2026)",
        startDate: "2026-12-15",
        endDate: "2026-12-21",
        maxCapacity: 12,
        enrolledCount: 4,
        status: "upcoming",
      },
    ],
    isPublished: true,
    createdAt: "2026-11-01T10:00:00Z",
    updatedAt: "2026-11-17T12:00:00Z",
  },
];

export function getAllProgrammes(includeDrafts = true): Programme[] {
  const programmes = readJsonFile<Programme[]>("programmes.json", INITIAL_PROGRAMMES);
  if (includeDrafts) return programmes;
  return programmes.filter((p) => p.isPublished);
}

export function getProgrammeBySlug(slug: string): Programme | undefined {
  const programmes = getAllProgrammes(true);
  return programmes.find((p) => p.slug === slug);
}

export function saveProgramme(data: Partial<Programme> & { title: string }): Programme {
  const programmes = getAllProgrammes(true);

  if (data.id) {
    const idx = programmes.findIndex((p) => p.id === data.id);
    if (idx >= 0) {
      const updated: Programme = {
        ...programmes[idx],
        ...data,
        updatedAt: new Date().toISOString(),
      };
      programmes[idx] = updated;
      writeJsonFile("programmes.json", programmes);
      return updated;
    }
  }

  const id = `prog-${Date.now()}`;
  const baseSlug = data.slug || data.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  let slug = baseSlug;
  let counter = 1;
  while (programmes.some((p) => p.slug === slug)) {
    slug = `${baseSlug}-${counter++}`;
  }

  const newProgramme: Programme = {
    id,
    slug,
    title: data.title,
    shortDescription: data.shortDescription || "",
    fullDescription: data.fullDescription || "",
    durationLabel: data.durationLabel || "7 Days / 6 Nights",
    durationDays: data.durationDays || 7,
    dailySessionMinutes: data.dailySessionMinutes || 180,
    format: data.format || "group",
    delivery: data.delivery || "onsite",
    priceINR: data.priceINR || 28000,
    priceUSD: data.priceUSD || 420,
    leadFacilitatorIds: data.leadFacilitatorIds || ["therapist-1"],
    location: data.location || "Tresor Nursing Home, 9, St Louis St, White Town, Puducherry – 605001, India.",
    maxCapacity: data.maxCapacity || 12,
    imageUrl:
      data.imageUrl ||
      "https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=1200&q=80",
    itinerary: data.itinerary || [],
    inclusions: data.inclusions || [],
    preparationGuidelines: data.preparationGuidelines || [],
    cohorts: data.cohorts || [],
    isPublished: data.isPublished !== undefined ? data.isPublished : false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  programmes.push(newProgramme);
  writeJsonFile("programmes.json", programmes);
  return newProgramme;
}

export function duplicateProgramme(id: string): Programme | null {
  const programmes = getAllProgrammes(true);
  const target = programmes.find((p) => p.id === id);
  if (!target) return null;

  const duplicated = saveProgramme({
    ...target,
    id: undefined,
    slug: `${target.slug}-copy`,
    title: `${target.title} (Cohort Copy)`,
    isPublished: false,
  });
  return duplicated;
}

export function deleteProgramme(id: string): boolean {
  const programmes = getAllProgrammes(true);
  const filtered = programmes.filter((p) => p.id !== id);
  writeJsonFile("programmes.json", filtered);
  return true;
}

// ==================== MEDIA LIBRARY ====================

export function getAllMediaAssets(): MediaAsset[] {
  return readJsonFile<MediaAsset[]>("media_assets.json", [
    {
      id: "media-1",
      fileName: "palming-practice.webp",
      originalName: "natural_palming_pondicherry.webp",
      publicUrl: "https://images.unsplash.com/photo-1545205597-3d9d02c29597?auto=format&fit=crop&w=1200&q=80",
      fileSizeBytes: 245000,
      mimeType: "image/webp",
      altText: "Participant practicing yogic palming in natural light",
      uploadedByStaffId: "staff-admin-1",
      uploadedByStaffName: "Dr. Sivakumar",
      createdAt: "2026-11-01T10:00:00Z",
    },
    {
      id: "media-2",
      fileName: "forest-retreat.webp",
      originalName: "pondicherry_vision_centre.webp",
      publicUrl: "https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=1000&q=80",
      fileSizeBytes: 310000,
      mimeType: "image/webp",
      altText: "Tranquil holistic eye care centre in Pondicherry",
      uploadedByStaffId: "staff-admin-1",
      uploadedByStaffName: "Dr. Sivakumar",
      createdAt: "2026-11-05T12:00:00Z",
    },
  ]);
}

export function saveMediaAsset(asset: Omit<MediaAsset, "id" | "createdAt">): MediaAsset {
  const assets = getAllMediaAssets();
  const newAsset: MediaAsset = {
    ...asset,
    id: `media-${Date.now()}`,
    createdAt: new Date().toISOString(),
  };
  assets.unshift(newAsset);
  writeJsonFile("media_assets.json", assets);
  return newAsset;
}

export function deleteMediaAsset(id: string): boolean {
  const assets = getAllMediaAssets();
  const filtered = assets.filter((a) => a.id !== id);
  writeJsonFile("media_assets.json", filtered);
  return true;
}

// ==================== CMS REVISIONS & ROLLBACK ====================

export function getCmsRevisions(sectionKey = "global_settings"): CmsRevision[] {
  const revisions = readJsonFile<CmsRevision[]>("cms_revisions.json", []);
  return revisions.filter((r) => r.sectionKey === sectionKey);
}

export function createCmsRevision(
  sectionKey: string,
  title: string,
  snapshot: Record<string, any>,
  staffUser: { id: string; fullName: string }
): CmsRevision {
  const revisions = readJsonFile<CmsRevision[]>("cms_revisions.json", []);
  const newRevision: CmsRevision = {
    id: `rev-${Date.now()}`,
    sectionKey,
    title,
    snapshotJson: snapshot,
    authorStaffId: staffUser.id,
    authorStaffName: staffUser.fullName,
    createdAt: new Date().toISOString(),
  };
  revisions.unshift(newRevision);
  writeJsonFile("cms_revisions.json", revisions.slice(0, 50)); // retain last 50 revisions
  return newRevision;
}

export function rollbackCmsRevision(revisionId: string): boolean {
  const revisions = readJsonFile<CmsRevision[]>("cms_revisions.json", []);
  const target = revisions.find((r) => r.id === revisionId);
  if (!target) return false;

  if (target.sectionKey === "global_settings") {
    saveSiteContent(target.snapshotJson as Partial<SiteContent>);
    return true;
  }
  return false;
}

// ==================== AUDIT LOGS ====================

export function getAuditLogs(): AuditLogEntry[] {
  return readJsonFile<AuditLogEntry[]>("audit_logs.json", [
    {
      id: "audit-init",
      staffId: "staff-admin-1",
      staffEmail: "admin@auroperfectvision.com",
      staffName: "Dr. Sivakumar (Admin)",
      action: "SYSTEM_INITIALIZED",
      entityType: "System",
      entityId: "system-init",
      details: { note: "Auro Perfect Vision Secure CMS Initialized" },
      timestamp: new Date().toISOString(),
    },
  ]);
}

export function logAuditEvent(entry: Omit<AuditLogEntry, "id" | "timestamp">): AuditLogEntry {
  const logs = getAuditLogs();
  const newEntry: AuditLogEntry = {
    ...entry,
    id: `audit-${Date.now()}`,
    timestamp: new Date().toISOString(),
  };
  logs.unshift(newEntry);
  writeJsonFile("audit_logs.json", logs.slice(0, 200)); // retain last 200 log entries
  return newEntry;
}

// ==================== AUTHORITATIVE AWAITED MYSQL-FIRST CMS HELPERS ====================

export async function saveEffectiveSiteContent(
  data: Partial<SiteContent>,
  expectedUpdatedAt?: string
): Promise<SiteContent> {
  const current = await getEffectiveSiteContent(isMySQLConfigured());
  const { expectedUpdatedAt: _ignored, ...cleanData } = data as Partial<SiteContent> & {
    expectedUpdatedAt?: string;
  };
  const updated: SiteContent = {
    ...current,
    ...cleanData,
    updatedAt: new Date().toISOString(),
  };

  if (isMySQLConfigured()) {
    const saved = await db.dbSaveSiteContent(updated, expectedUpdatedAt);
    cmsMemoryStore.set("site_content.json", saved);
    return saved;
  }

  if (expectedUpdatedAt && current.updatedAt && current.updatedAt !== expectedUpdatedAt) {
    throw new Error(
      "CMS_CONFLICT: Site content was updated by another administrator. Please reload before saving."
    );
  }

  writeJsonFile("site_content.json", updated);
  return updated;
}

export async function saveEffectiveOffering(
  offeringData: Partial<Offering> & { title: string }
): Promise<Offering> {
  const offerings = await getEffectiveOfferings(true);
  let target: Offering;

  if (offeringData.id) {
    const idx = offerings.findIndex((o) => o.id === offeringData.id);
    if (idx >= 0) {
      target = { ...offerings[idx], ...offeringData };
      offerings[idx] = target;
    } else {
      target = buildNewOfferingRecord(offeringData, offerings);
      offerings.push(target);
    }
  } else {
    target = buildNewOfferingRecord(offeringData, offerings);
    offerings.push(target);
  }

  if (isMySQLConfigured()) {
    const saved = await db.dbSaveOffering(target);
    cmsMemoryStore.set("offerings.json", offerings);
    return saved;
  }

  writeJsonFile("offerings.json", offerings);
  return target;
}

function buildNewOfferingRecord(
  offeringData: Partial<Offering> & { title: string },
  existingOfferings: Offering[]
): Offering {
  const id = offeringData.id || `off-${Date.now()}`;
  const baseSlug =
    offeringData.slug ||
    offeringData.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  let slug = baseSlug;
  let counter = 1;
  while (existingOfferings.some((o) => o.slug === slug && o.id !== id)) {
    slug = `${baseSlug}-${counter++}`;
  }

  return {
    id,
    slug,
    title: offeringData.title,
    category: offeringData.category || UNCATEGORIZED_CATEGORY_NAME,
    shortDescription: offeringData.shortDescription || "",
    fullDescription: offeringData.fullDescription || offeringData.shortDescription || "",
    durationMinutes: offeringData.durationMinutes || 60,
    format: offeringData.format || "individual",
    delivery: offeringData.delivery || "onsite",
    price: offeringData.price || { inr: 2000, usd: 40, taxInclusive: true },
    assignedTherapistIds: offeringData.assignedTherapistIds || ["therapist-1"],
    maxCapacity: offeringData.maxCapacity || 1,
    isFlagshipProgramme: Boolean(offeringData.isFlagshipProgramme),
    featured: Boolean(offeringData.featured),
    suitableFor: offeringData.suitableFor || ["General eye strain relief"],
    whatToExpect: offeringData.whatToExpect || ["Guided ocular relaxation"],
    programmeSyllabus: offeringData.programmeSyllabus || [],
    imageUrl:
      offeringData.imageUrl ||
      "/images/hero-carousel/eye-yoga.webp",
    isPublished: offeringData.isPublished !== undefined ? offeringData.isPublished : false,
  };
}

export async function duplicateEffectiveOffering(id: string): Promise<Offering | null> {
  const offerings = await getEffectiveOfferings(true);
  const target = offerings.find((o) => o.id === id);
  if (!target) return null;

  return saveEffectiveOffering({
    ...target,
    id: `off-${Date.now()}`,
    title: `${target.title} (Draft Copy)`,
    slug: `${target.slug}-copy-${Date.now().toString().slice(-4)}`,
    isPublished: false,
    featured: false,
  });
}

export async function deleteEffectiveOffering(id: string): Promise<boolean> {
  const offerings = await getEffectiveOfferings(true);
  const filtered = offerings.filter((o) => o.id !== id);
  if (filtered.length === offerings.length) return false;

  if (isMySQLConfigured()) {
    const deleted = await db.dbDeleteOffering(id);
    cmsMemoryStore.set("offerings.json", filtered);
    return deleted;
  }

  writeJsonFile("offerings.json", filtered);
  return true;
}

export async function saveEffectiveTherapist(
  therapistData: Partial<Therapist> & { displayName: string }
): Promise<Therapist> {
  const therapists = await getEffectiveTherapists(true);
  let target: Therapist;

  if (therapistData.id) {
    const idx = therapists.findIndex((t) => t.id === therapistData.id);
    if (idx >= 0) {
      target = { ...therapists[idx], ...therapistData };
      therapists[idx] = target;
    } else {
      target = buildNewTherapistRecord(therapistData);
      therapists.push(target);
    }
  } else {
    target = buildNewTherapistRecord(therapistData);
    therapists.push(target);
  }

  if (isMySQLConfigured()) {
    const saved = await db.dbSaveTherapist(target);
    cmsMemoryStore.set("therapists.json", therapists);
    return saved;
  }

  writeJsonFile("therapists.json", therapists);
  return target;
}

function buildNewTherapistRecord(
  therapistData: Partial<Therapist> & { displayName: string }
): Therapist {
  const id = therapistData.id || `therapist-${Date.now()}`;
  const slug =
    therapistData.slug ||
    therapistData.displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  return {
    id,
    slug,
    displayName: therapistData.displayName,
    roleTitle: therapistData.roleTitle || "Senior Ophthalmologist",
    bio: therapistData.bio || "",
    specialties: therapistData.specialties || [],
    qualifications: therapistData.qualifications || "",
    photoUrl: therapistData.photoUrl || "",
    assignedOfferingIds: therapistData.assignedOfferingIds || [],
    email: therapistData.email || "",
    phone: therapistData.phone || "",
    isPublished: therapistData.isPublished !== undefined ? therapistData.isPublished : true,
  };
}

export async function archiveEffectiveTherapist(
  therapistId: string,
  options?: { force?: boolean; reassignToTherapistId?: string }
): Promise<{
  success: boolean;
  blockedByBookings?: boolean;
  upcomingCount?: number;
  upcomingBookings?: Booking[];
  therapist?: Therapist;
  message?: string;
}> {
  const therapists = await getEffectiveTherapists(true);
  const idx = therapists.findIndex((t) => t.id === therapistId);
  if (idx < 0) return { success: false, message: "Therapist not found" };

  const allBookings = await getEffectiveBookings();
  const today = new Date().toISOString().split("T")[0];
  const upcoming = allBookings.filter(
    (b) => b.therapistId === therapistId && b.status !== "cancelled" && b.date >= today
  );

  if (upcoming.length > 0 && !options?.force && !options?.reassignToTherapistId) {
    return {
      success: false,
      blockedByBookings: true,
      upcomingCount: upcoming.length,
      upcomingBookings: upcoming,
      message: `Therapist has ${upcoming.length} upcoming appointments. Please reassign or cancel them before archiving.`,
    };
  }

  if (options?.reassignToTherapistId) {
    const targetTherapist = therapists.find((t) => t.id === options.reassignToTherapistId);
    if (!targetTherapist) {
      throw new Error("Target therapist not found for reassignment.");
    }
    for (const b of upcoming) {
      const updatedBooking: Booking = {
        ...b,
        therapistId: targetTherapist.id,
        therapistName: targetTherapist.displayName,
      };
      if (isMySQLConfigured()) {
        await db.dbSaveBooking(updatedBooking);
      }
      saveBooking(updatedBooking);
    }
  }

  const updated: Therapist = {
    ...therapists[idx],
    isArchived: true,
    status: "archived",
    isPublished: false,
  };
  therapists[idx] = updated;

  if (isMySQLConfigured()) {
    await db.dbSaveTherapist(updated);
    cmsMemoryStore.set("therapists.json", therapists);
    return { success: true, therapist: updated };
  }

  writeJsonFile("therapists.json", therapists);
  return { success: true, therapist: updated };
}

export async function reactivateEffectiveTherapist(therapistId: string): Promise<{
  success: boolean;
  therapist?: Therapist;
  message?: string;
}> {
  const therapists = await getEffectiveTherapists(true);
  const idx = therapists.findIndex((t) => t.id === therapistId);
  if (idx < 0) return { success: false, message: "Therapist not found" };

  const updated: Therapist = {
    ...therapists[idx],
    isArchived: false,
    status: "active",
    isPublished: true,
  };
  therapists[idx] = updated;

  if (isMySQLConfigured()) {
    await db.dbSaveTherapist(updated);
    cmsMemoryStore.set("therapists.json", therapists);
    return { success: true, therapist: updated };
  }

  writeJsonFile("therapists.json", therapists);
  return { success: true, therapist: updated };
}

export async function getEffectiveProgrammes(includeDrafts = true): Promise<Programme[]> {
  if (isMySQLConfigured()) {
    const dbProgs = await db.dbGetAllProgrammes(includeDrafts);
    if (dbProgs.length > 0) {
      if (includeDrafts) cmsMemoryStore.set("programmes.json", dbProgs);
      return dbProgs;
    }
  }
  return getAllProgrammes(includeDrafts);
}

export async function saveEffectiveProgramme(
  data: Partial<Programme> & { title: string }
): Promise<Programme> {
  const programmes = await getEffectiveProgrammes(true);
  let target: Programme;

  if (data.id) {
    const idx = programmes.findIndex((p) => p.id === data.id);
    if (idx >= 0) {
      target = { ...programmes[idx], ...data, updatedAt: new Date().toISOString() };
      programmes[idx] = target;
    } else {
      target = buildNewProgrammeRecord(data, programmes);
      programmes.push(target);
    }
  } else {
    target = buildNewProgrammeRecord(data, programmes);
    programmes.push(target);
  }

  if (isMySQLConfigured()) {
    const saved = await db.dbSaveProgramme(target);
    cmsMemoryStore.set("programmes.json", programmes);
    return saved;
  }

  writeJsonFile("programmes.json", programmes);
  return target;
}

function buildNewProgrammeRecord(
  data: Partial<Programme> & { title: string },
  existing: Programme[]
): Programme {
  const id = data.id || `prog-${Date.now()}`;
  const baseSlug = data.slug || data.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  let slug = baseSlug;
  let counter = 1;
  while (existing.some((p) => p.slug === slug && p.id !== id)) {
    slug = `${baseSlug}-${counter++}`;
  }

  return {
    id,
    slug,
    title: data.title,
    shortDescription: data.shortDescription || "",
    fullDescription: data.fullDescription || "",
    durationLabel: data.durationLabel || "7 Days / 6 Nights",
    durationDays: data.durationDays || 7,
    dailySessionMinutes: data.dailySessionMinutes || 180,
    format: data.format || "group",
    delivery: data.delivery || "onsite",
    priceINR: data.priceINR || 28000,
    priceUSD: data.priceUSD || 420,
    leadFacilitatorIds: data.leadFacilitatorIds || ["therapist-1"],
    location:
      data.location ||
      "Tresor Nursing Home, 9, St Louis St, White Town, Puducherry – 605001, India.",
    maxCapacity: data.maxCapacity || 12,
    imageUrl: data.imageUrl || "/images/hero-carousel/eye-yoga.webp",
    itinerary: data.itinerary || [],
    inclusions: data.inclusions || [],
    preparationGuidelines: data.preparationGuidelines || [],
    cohorts: data.cohorts || [],
    isPublished: data.isPublished !== undefined ? data.isPublished : false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function duplicateEffectiveProgramme(id: string): Promise<Programme | null> {
  const programmes = await getEffectiveProgrammes(true);
  const target = programmes.find((p) => p.id === id);
  if (!target) return null;

  return saveEffectiveProgramme({
    ...target,
    id: undefined,
    slug: `${target.slug}-copy-${Date.now().toString().slice(-4)}`,
    title: `${target.title} (Cohort Copy)`,
    isPublished: false,
  });
}

export async function deleteEffectiveProgramme(id: string): Promise<boolean> {
  const programmes = await getEffectiveProgrammes(true);
  const filtered = programmes.filter((p) => p.id !== id);
  if (isMySQLConfigured()) {
    const deleted = await db.dbDeleteProgramme(id);
    cmsMemoryStore.set("programmes.json", filtered);
    return deleted;
  }
  writeJsonFile("programmes.json", filtered);
  return true;
}

export async function getEffectiveBlogPosts(includeDrafts = true): Promise<BlogPost[]> {
  if (isMySQLConfigured()) {
    try {
      const dbBlogs = await db.dbGetAllBlogPosts(includeDrafts);
      if (dbBlogs.length > 0) {
        if (includeDrafts) cmsMemoryStore.set("blog_posts.json", dbBlogs);
        return dbBlogs;
      }
    } catch (err: any) {
      console.warn("[getEffectiveBlogPosts MySQL Notice]:", err.message);
    }
  }
  return getAllBlogPosts(includeDrafts);
}

export async function getEffectiveBlogPostBySlug(slug: string): Promise<BlogPost | undefined> {
  if (isMySQLConfigured()) {
    try {
      const found = await db.dbGetBlogPostBySlug(slug);
      if (found) return found;
    } catch (err: any) {
      console.warn("[getEffectiveBlogPostBySlug MySQL Notice]:", err.message);
    }
  }
  return getBlogPostBySlug(slug);
}

export async function saveEffectiveBlogPost(
  postData: Partial<BlogPost> & { title: string }
): Promise<BlogPost> {
  const blogs = await getEffectiveBlogPosts(true);
  let target: BlogPost;

  if (postData.id) {
    const idx = blogs.findIndex((b) => b.id === postData.id);
    if (idx >= 0) {
      target = { ...blogs[idx], ...postData };
      blogs[idx] = target;
    } else {
      target = {
        id: postData.id,
        slug: postData.slug || postData.title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        title: postData.title,
        excerpt: postData.excerpt || "",
        content: postData.content || "",
        category: postData.category || "Eye Wellness",
        readTime: postData.readTime || "4 min read",
        publishedDate: postData.publishedDate || new Date().toISOString().split("T")[0],
        authorName: postData.authorName || "Auro Perfect Vision",
        coverImage: postData.coverImage || "/images/hero-carousel/eye-yoga.webp",
        isPublished: postData.isPublished !== undefined ? postData.isPublished : false,
      };
      blogs.unshift(target);
    }
  } else {
    target = {
      id: `blog-${Date.now()}`,
      slug: postData.slug || postData.title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      title: postData.title,
      excerpt: postData.excerpt || "",
      content: postData.content || "",
      category: postData.category || "Eye Wellness",
      readTime: postData.readTime || "4 min read",
      publishedDate: postData.publishedDate || new Date().toISOString().split("T")[0],
      authorName: postData.authorName || "Auro Perfect Vision",
      coverImage: postData.coverImage || "/images/hero-carousel/eye-yoga.webp",
      isPublished: postData.isPublished !== undefined ? postData.isPublished : false,
    };
    blogs.unshift(target);
  }

  if (isMySQLConfigured()) {
    const saved = await db.dbSaveBlogPost(target);
    cmsMemoryStore.set("blog_posts.json", blogs);
    return saved;
  }

  writeJsonFile("blog_posts.json", blogs);
  return target;
}

export async function getEffectiveMediaAssets(): Promise<MediaAsset[]> {
  if (isMySQLConfigured()) {
    const dbMedia = await db.dbGetAllMediaAssets();
    if (dbMedia.length > 0) {
      cmsMemoryStore.set("media_assets.json", dbMedia);
      return dbMedia;
    }
  }
  return getAllMediaAssets();
}

export async function saveEffectiveMediaAsset(
  asset: Omit<MediaAsset, "id" | "createdAt"> & { id?: string }
): Promise<MediaAsset> {
  const assets = await getEffectiveMediaAssets();
  const newAsset: MediaAsset = {
    ...asset,
    id: asset.id || `media-${Date.now()}`,
    createdAt: new Date().toISOString(),
  };

  if (isMySQLConfigured()) {
    const saved = await db.dbSaveMediaAsset(newAsset);
    assets.unshift(saved);
    cmsMemoryStore.set("media_assets.json", assets);
    return saved;
  }

  assets.unshift(newAsset);
  writeJsonFile("media_assets.json", assets);
  return newAsset;
}

export async function deleteEffectiveMediaAsset(id: string): Promise<boolean> {
  const assets = await getEffectiveMediaAssets();
  const filtered = assets.filter((a) => a.id !== id);
  if (isMySQLConfigured()) {
    const deleted = await db.dbDeleteMediaAsset(id);
    cmsMemoryStore.set("media_assets.json", filtered);
    return deleted;
  }
  writeJsonFile("media_assets.json", filtered);
  return true;
}

export async function getEffectiveWeeklySchedule(
  therapistId = "global"
): Promise<RecurringScheduleDay[]> {
  const key = therapistId || "global";
  if (isMySQLConfigured()) {
    try {
      const dbSched = await db.dbGetWeeklySchedule(key);
      if (dbSched.length > 0) {
        cmsMemoryStore.set(`weekly_schedule_${key}.json`, dbSched);
        return dbSched;
      }
      if (key !== "global") {
        const globalSched = await db.dbGetWeeklySchedule("global");
        if (globalSched.length > 0) {
          cmsMemoryStore.set("weekly_schedule.json", globalSched);
          return globalSched;
        }
      }
    } catch (err: any) {
      console.warn("[getEffectiveWeeklySchedule MySQL Notice]:", err.message);
    }
  }
  if (key !== "global") {
    const custom = cmsMemoryStore.get(`weekly_schedule_${key}.json`) as RecurringScheduleDay[] | undefined;
    if (custom && custom.length > 0) return custom;
  }
  return getWeeklySchedule();
}

export async function saveEffectiveWeeklySchedule(
  schedule: RecurringScheduleDay[],
  therapistId = "global"
): Promise<RecurringScheduleDay[]> {
  const key = therapistId || "global";
  if (isMySQLConfigured()) {
    const saved = await db.dbSaveWeeklySchedule(schedule, key);
    cmsMemoryStore.set(key === "global" ? "weekly_schedule.json" : `weekly_schedule_${key}.json`, saved);
    return saved;
  }
  if (key === "global") {
    saveWeeklySchedule(schedule);
  } else {
    cmsMemoryStore.set(`weekly_schedule_${key}.json`, schedule);
  }
  return schedule;
}

export async function getEffectiveTherapistScheduleMap(
  therapistIds: string[]
): Promise<Record<string, RecurringScheduleDay[]>> {
  const map: Record<string, RecurringScheduleDay[]> = {};
  await Promise.all(
    therapistIds.map(async (tid) => {
      map[tid] = await getEffectiveWeeklySchedule(tid);
    })
  );
  return map;
}

export async function getEffectiveLeaveExceptions(): Promise<LeaveException[]> {
  if (isMySQLConfigured()) {
    try {
      const dbLeaves = await db.dbGetLeaveExceptions();
      cmsMemoryStore.set("leave_exceptions.json", dbLeaves);
      return dbLeaves;
    } catch (err: any) {
      console.warn("[getEffectiveLeaveExceptions MySQL Notice]:", err.message);
    }
  }
  return getLeaveExceptions();
}

export async function addEffectiveLeaveException(
  date: string,
  reason: string,
  therapistId = "therapist-1"
): Promise<LeaveException> {
  const newLeave: LeaveException = {
    id: `leave-${Date.now()}`,
    therapistId,
    date,
    reason: reason || "Scheduled Leave",
    allDay: true,
  };
  if (isMySQLConfigured()) {
    const saved = await db.dbSaveLeaveException(newLeave);
    const leaves = await getEffectiveLeaveExceptions();
    cmsMemoryStore.set("leave_exceptions.json", leaves);
    return saved;
  }
  return addLeaveException(date, reason, therapistId);
}

export async function removeEffectiveLeaveException(id: string): Promise<void> {
  if (isMySQLConfigured()) {
    await db.dbDeleteLeaveException(id);
    const leaves = await getEffectiveLeaveExceptions();
    cmsMemoryStore.set("leave_exceptions.json", leaves);
    return;
  }
  removeLeaveException(id);
}

export async function getEffectiveIntakeTemplates(): Promise<IntakeTemplate[]> {
  if (isMySQLConfigured()) {
    try {
      const dbTpls = await db.dbGetIntakeTemplates();
      if (dbTpls.length > 0) {
        cmsMemoryStore.set("intake_templates.json", dbTpls);
        return dbTpls;
      }
    } catch (err: any) {
      console.warn("[getEffectiveIntakeTemplates MySQL Notice]:", err.message);
    }
  }
  return getIntakeTemplates();
}

export async function getEffectiveIntakeTemplateForOffering(
  offeringId: string
): Promise<IntakeTemplate> {
  const templates = await getEffectiveIntakeTemplates();
  const found = templates.find((t) => t.offeringId === offeringId);
  if (found) return found;
  return getIntakeTemplateForOffering(offeringId);
}

export async function saveEffectiveIntakeTemplate(
  offeringId: string,
  fields: any[]
): Promise<IntakeTemplate> {
  const templates = await getEffectiveIntakeTemplates();
  const idx = templates.findIndex((t) => t.offeringId === offeringId);
  const updated: IntakeTemplate =
    idx >= 0
      ? { ...templates[idx], version: templates[idx].version + 1, fields }
      : { id: `tpl-${Date.now()}`, offeringId, version: 1, isPublished: true, fields };

  if (isMySQLConfigured()) {
    const saved = await db.dbSaveIntakeTemplate(updated);
    if (idx >= 0) templates[idx] = saved;
    else templates.push(saved);
    cmsMemoryStore.set("intake_templates.json", templates);
    return saved;
  }

  return saveIntakeTemplate(offeringId, fields);
}

export async function getEffectiveCmsRevisions(
  sectionKey = "global_settings"
): Promise<CmsRevision[]> {
  if (isMySQLConfigured()) {
    return await db.dbGetCmsRevisions(sectionKey);
  }
  return getCmsRevisions(sectionKey);
}

export async function createEffectiveCmsRevision(
  sectionKey: string,
  title: string,
  snapshot: Record<string, any>,
  staffUser: { id: string; fullName: string }
): Promise<CmsRevision> {
  const rev: CmsRevision = {
    id: `rev-${Date.now()}`,
    sectionKey,
    title,
    snapshotJson: snapshot,
    authorStaffId: staffUser.id,
    authorStaffName: staffUser.fullName,
    createdAt: new Date().toISOString(),
  };
  if (isMySQLConfigured()) {
    return await db.dbCreateCmsRevision(rev);
  }
  return createCmsRevision(sectionKey, title, snapshot, staffUser);
}

export async function rollbackEffectiveCmsRevision(revisionId: string): Promise<boolean> {
  const revisions = await getEffectiveCmsRevisions("global_settings");
  const target = revisions.find((r) => r.id === revisionId);
  if (!target) return false;
  if (target.sectionKey === "global_settings") {
    await saveEffectiveSiteContent(target.snapshotJson as Partial<SiteContent>);
    return true;
  }
  return false;
}

export async function logEffectiveAuditEvent(
  entry: Omit<AuditLogEntry, "id" | "timestamp">
): Promise<AuditLogEntry> {
  const newEntry: AuditLogEntry = {
    ...entry,
    id: `audit-${Date.now()}`,
    timestamp: new Date().toISOString(),
  };
  if (isMySQLConfigured()) {
    try {
      await db.dbLogAuditEvent(newEntry);
    } catch (err: any) {
      console.warn("[Audit Log DB Warning]:", err.message);
    }
    return newEntry;
  }
  return logAuditEvent(entry);
}

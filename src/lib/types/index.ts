export type OfferingFormat = 'individual' | 'group';
export type OfferingDelivery = 'online' | 'onsite' | 'hybrid';
export type OfferingCategory =
  | 'Uncategorized'
  | 'eye-yoga'
  | 'stress-relief'
  | 'specialized-therapy'
  | 'vision-skills'
  | 'programmes'
  | (string & {});

export interface PriceConfig {
  inr: number;
  usd: number;
  taxInclusive: boolean;
}

export interface Offering {
  id: string;
  slug: string;
  title: string;
  category: OfferingCategory;
  shortDescription: string;
  fullDescription: string;
  durationMinutes: number;
  format: OfferingFormat;
  delivery: OfferingDelivery;
  price: PriceConfig;
  assignedTherapistIds: string[];
  maxCapacity: number;
  isFlagshipProgramme: boolean;
  featured: boolean;
  suitableFor: string[];
  whatToExpect: string[];
  programmeSyllabus?: {
    stepNumber: number;
    title: string;
    description: string;
  }[];
  imageUrl: string;
  isPublished: boolean;
}

export interface Therapist {
  id: string;
  slug: string;
  displayName: string;
  roleTitle: string;
  bio: string;
  specialties: string[];
  qualifications: string;
  photoUrl: string;
  assignedOfferingIds: string[];
  email: string;
  phone: string;
  isPublished: boolean;
  isArchived?: boolean;
  status?: 'active' | 'archived';
}

export interface RecurringScheduleDay {
  dayOfWeek: number; // 0=Sun, 1=Mon, ..., 6=Sat
  dayName: string;
  active: boolean;
  slots: {
    id?: string;
    startTime: string; // e.g. "09:00"
    endTime: string;   // e.g. "13:00"
  }[];
  slotDurationMinutes: number;
  bufferMinutes: number;
}

export interface LeaveException {
  id: string;
  therapistId: string;
  date: string; // YYYY-MM-DD
  reason: string;
  allDay: boolean;
}

export type IntakeFieldType = 'text' | 'textarea' | 'select' | 'radio' | 'checkbox' | 'number' | 'phone' | 'email';

export interface IntakeField {
  id: string;
  fieldKey: string;
  label: string;
  fieldType: IntakeFieldType;
  placeholder?: string;
  helpText?: string;
  options?: string[]; // for select/radio/checkbox
  isRequired: boolean;
  displayOrder: number;
  onlyVisibleToTherapist?: boolean;
}

export interface IntakeTemplate {
  id: string;
  offeringId: string;
  version: number;
  fields: IntakeField[];
  isPublished: boolean;
}

export type BookingStatus =
  | 'draft'
  | 'awaiting_online_payment'
  | 'pending_approval'
  | 'pending_offline_confirmation'
  | 'confirmed'
  | 'cancelled'
  | 'completed'
  | 'needs_review';

export type PaymentMethod =
  | 'online_razorpay'
  | 'online_paypal'
  | 'offline_cash'
  | 'offline_bank_transfer';

export type PaymentStatus =
  | 'not_started'
  | 'pending'
  | 'paid'
  | 'captured'
  | 'failed'
  | 'refunded'
  | 'offline_confirmed';

export interface Booking {
  id: string;
  bookingReference: string; // e.g. "APV-2026-X8Y2K"
  offeringId: string;
  offeringTitle: string;
  therapistId: string;
  therapistName: string;
  date: string; // YYYY-MM-DD
  timeSlot: string; // "10:00 AM - 11:00 AM"
  clientTimezone: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  seatsBooked: number;
  currency: 'INR' | 'USD';
  totalAmount: number;
  status: BookingStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  intakeAnswers: Record<string, any>;
  offlineConfirmedByStaff?: string;
  offlineConfirmedAt?: string;
  invoiceIssued: boolean;
  invoiceNumber?: string;
  createdAt: string;
}

export interface PaymentTransaction {
  id: string;
  bookingId: string;
  gateway: 'razorpay' | 'paypal' | 'offline';
  gatewayPaymentId?: string;
  gatewayOrderId?: string;
  amount: number;
  currency: 'INR' | 'USD';
  status: 'pending' | 'captured' | 'failed' | 'refunded';
  rawResponse?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceCategory {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface InvoiceLineItem {
  id: string;
  description: string;
  itemType?: 'consultation' | 'therapy' | 'package' | 'product' | 'custom';
  sacHsnCode?: string;
  quantity: number;
  unitPriceINR: number;
  discountINR?: number;
  totalINR: number;
}

export interface InvoicePaymentRecord {
  id: string;
  invoiceId: string;
  amountINR: number;
  paymentMethod: string;
  paymentDate: string;
  transactionReference?: string;
  notes?: string;
  recordedByStaffId?: string;
  recordedByStaffName?: string;
  createdAt: string;
}

export interface BillingSettings {
  id: string;
  taxEnabled: boolean;
  taxLabel: string;
  taxRatePercent: number;
  taxRegistrationId: string;
  documentType?: 'invoice' | 'tax_invoice' | 'receipt';
  clinicName?: string;
  clinicAddress?: string;
  clinicPhone?: string;
  clinicEmail?: string;
  clinicWebsite?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankName?: string;
  bankIfscCode?: string;
  upiId?: string;
  paymentQrUrl?: string;
  paymentTerms?: string;
  authorizedSignatoryName?: string;
  authorizedSignatureUrl?: string;
  updatedAt: string;
}

export interface InvoiceRecord {
  id: string;
  bookingId?: string;
  invoiceNumber: string;
  clientContactId?: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  customerAddress?: string;
  practitionerName?: string;
  serviceDate?: string;
  invoiceDate?: string;
  dueDate?: string;
  items?: InvoiceLineItem[];
  subtotalAmount?: number;
  discountAmount?: number;
  taxLabel?: string;
  taxRatePercent?: number;
  taxAmount?: number;
  totalAmount: number;
  paidAmount?: number;
  pendingAmount?: number;
  currency: 'INR' | 'USD';
  status: 'draft' | 'issued' | 'paid' | 'pending' | 'cancelled';
  paymentStatus?: 'unpaid' | 'partial' | 'paid' | 'refunded';
  paymentMethod?: string;
  paidAt?: string;
  paidByStaff?: string;
  paymentHistory?: InvoicePaymentRecord[];
  draftInitialPayment?: {
    amountINR?: number;
    paymentMethod?: string;
    paymentDate?: string;
    transactionReference?: string;
    notes?: string;
  };
  notes?: string;
  createdByStaffId?: string;
  createdByStaffName?: string;
  finalizedAt?: string;
  finalizedByStaffName?: string;
  pdfStoragePath?: string;
  issuedAt: string;
  createdAt: string;
}

export interface BlogPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  category: string;
  readTime: string;
  publishedDate: string;
  authorName: string;
  coverImage: string;
  isPublished: boolean;
}

export type StaffRole = 'super_admin' | 'admin' | 'therapist';

export interface StaffUser {
  id: string;
  email: string;
  fullName: string;
  role: "super_admin" | "admin" | "therapist";
  therapistId?: string;
  phone?: string;
  passwordHash: string;
  salt: string;
  isActive: boolean;
  status?: "active" | "invited" | "suspended";
  invitationToken?: string;
  invitationSentAt?: string;
  invitationExpiresAt?: string;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HeroCarouselSlide {
  id: string;
  title: string;
  badge: string;
  subtitle: string;
  imageUrl: string;
  linkUrl: string;
  linkText: string;
  order: number;
  active: boolean;
}

export interface PerspectiveFeature {
  title: string;
  description: string;
}

export interface SiteContent {
  heroHeadline: string;
  heroSubtitle: string;
  heroImageUrl: string;
  heroCarouselSlides?: HeroCarouselSlide[];
  primaryCtaText: string;
  primaryCtaLink: string;
  aboutHeading: string;
  aboutSummary: string;
  phone: string;
  contactPhone?: string;
  contactPhoneSecondary?: string;
  contactWhatsApp?: string;
  email: string;
  contactEmail?: string;
  address: string;
  physicalAddress?: string;
  whatsappLink: string;
  openingHours: string;
  heroCtaLabel?: string;
  heroSecondaryCtaLabel?: string;
  secondaryCtaLink?: string;
  // Featured Service homepage section
  featuredServiceVisible?: boolean;
  featuredServiceId?: string;
  featuredServiceBadge?: string;
  featuredServiceHeading?: string;
  featuredServiceDescription?: string;
  featuredServiceImageUrl?: string;
  featuredServiceImageAlt?: string;
  featuredServiceLocation?: string;
  featuredServiceHighlights?: string[];
  featuredServicePrimaryLabel?: string;
  featuredServicePrimaryLink?: string;
  featuredServiceSecondaryLabel?: string;
  featuredServiceSecondaryLink?: string;
  // Eye Care & Clarity (Methodology Perspective) homepage section
  perspectiveVisible?: boolean;
  perspectiveBadge?: string;
  perspectiveHeading?: string;
  perspectiveDescription?: string;
  perspectiveImageUrl?: string;
  perspectiveImageAlt?: string;
  perspectiveFeatures?: PerspectiveFeature[];
  perspectiveCtaText?: string;
  perspectiveCtaLink?: string;
  updatedAt: string;
}

export * from './crm';
export * from './emr';

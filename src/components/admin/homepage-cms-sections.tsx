"use client";

import React, { useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Plus,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FlagshipProgrammesPreview } from "@/components/public/flagship-programmes-preview";
import { MethodologyPerspective } from "@/components/public/methodology-perspective";
import type { Offering, PerspectiveFeature, SiteContent } from "@/lib/types";

interface SectionEditorProps {
  siteContent: SiteContent;
  setSiteContent: (next: SiteContent) => void;
  offerings: Offering[];
  savingContent: boolean;
  savingDraft: boolean;
  onSaveDraft: () => void;
  onPublish: () => void;
  showToast: (msg: string) => void;
}

async function uploadCmsImage(file: File): Promise<string> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch("/api/admin/upload", {
    method: "POST",
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.url) {
    throw new Error(data?.error || "Image upload failed");
  }
  return data.url as string;
}

export function FeaturedServiceCmsEditor({
  siteContent,
  setSiteContent,
  offerings,
  savingContent,
  savingDraft,
  onSaveDraft,
  onPublish,
  showToast,
}: SectionEditorProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [newHighlight, setNewHighlight] = useState("");

  const publishedOfferings = offerings.filter((o) => o.isPublished !== false);
  const selectedService = siteContent.featuredServiceId
    ? publishedOfferings.find((o) => o.id === siteContent.featuredServiceId)
    : undefined;
  const isVisible = siteContent.featuredServiceVisible !== false;
  const actuallyVisible = isVisible && Boolean(selectedService);
  const visibilityBadgeLabel = actuallyVisible
    ? "Visible on Homepage"
    : !isVisible
    ? "Hidden (Disabled)"
    : !siteContent.featuredServiceId
    ? "Hidden (No Service Selected)"
    : "Hidden (Service Unavailable)";
  const highlights = Array.isArray(siteContent.featuredServiceHighlights)
    ? siteContent.featuredServiceHighlights
    : [];

  const handleSelectService = (serviceId: string) => {
    const svc = publishedOfferings.find((o) => o.id === serviceId);
    if (!svc) {
      setSiteContent({
        ...siteContent,
        featuredServiceId: "",
      });
      return;
    }
    setSiteContent({
      ...siteContent,
      featuredServiceId: svc.id,
      featuredServiceHeading: svc.title,
      featuredServiceDescription: svc.shortDescription || svc.fullDescription || "",
      featuredServiceImageUrl: svc.imageUrl || "",
      featuredServiceImageAlt: svc.title,
      featuredServicePrimaryLink: `/therapies/${svc.slug}`,
      featuredServiceSecondaryLink: `/book/${svc.slug}`,
      featuredServiceLocation:
        siteContent.featuredServiceLocation ??
        (svc.delivery === "online" ? "Online Video Session" : "Pondicherry, India"),
    });
    showToast(`Selected "${svc.title}". Derived details updated.`);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadCmsImage(file);
      setSiteContent({ ...siteContent, featuredServiceImageUrl: url });
      showToast("Featured service image uploaded!");
    } catch (err) {
      alert(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const addHighlight = () => {
    const text = newHighlight.trim();
    if (!text) return;
    setSiteContent({
      ...siteContent,
      featuredServiceHighlights: [...highlights, text],
    });
    setNewHighlight("");
  };

  const updateHighlight = (index: number, value: string) => {
    const next = [...highlights];
    next[index] = value;
    setSiteContent({ ...siteContent, featuredServiceHighlights: next });
  };

  const removeHighlight = (index: number) => {
    const next = highlights.filter((_, i) => i !== index);
    setSiteContent({ ...siteContent, featuredServiceHighlights: next });
  };

  const moveHighlight = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= highlights.length) return;
    const next = [...highlights];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setSiteContent({ ...siteContent, featuredServiceHighlights: next });
  };

  return (
    <div
      id="cms-featured-service"
      className="bg-white p-6 rounded-2xl border border-ink-border shadow-subtle space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-serif text-lg font-medium text-ink">Featured Service</h3>
            <Badge variant={actuallyVisible ? "success" : "warning"} className="text-[10px]">
              {visibilityBadgeLabel}
            </Badge>
          </div>
          <p className="text-xs text-ink-muted mt-1">
            Highlight any published service on the homepage. Duration, format, capacity, and default booking links derive automatically.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setSiteContent({
                ...siteContent,
                featuredServiceVisible: !isVisible,
              })
            }
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
              isVisible
                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                : "border-ink-border bg-canvas-light text-ink-muted"
            }`}
          >
            {isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{isVisible ? "Enabled" : "Disabled"}</span>
          </button>

          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="text-xs"
          >
            {showPreview ? "Hide Preview" : "Preview Section"}
          </Button>
        </div>
      </div>

      {/* Service Selection + Derived Facts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="space-y-1.5">
          <label className="block font-semibold text-ink">Selected Published Service</label>
          <select
            aria-label="Selected Published Service"
            value={siteContent.featuredServiceId || ""}
            onChange={(e) => handleSelectService(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light text-ink text-xs"
          >
            <option value="">— None selected (section hidden) —</option>
            {publishedOfferings.map((svc) => (
              <option key={svc.id} value={svc.id}>
                {svc.title} ({svc.durationMinutes} min • {svc.format})
              </option>
            ))}
          </select>
          {siteContent.featuredServiceId && !selectedService && (
            <p className="text-[11px] text-amber-700">
              Configured service is currently unavailable or unpublished. Section will stay hidden until a published service is selected.
            </p>
          )}
        </div>

        <div className="p-3 rounded-xl bg-canvas-light border border-ink-border/60 grid grid-cols-2 gap-2">
          <div>
            <span className="text-[10px] uppercase text-ink-muted block">Duration</span>
            <span className="font-semibold text-ink">
              {selectedService ? `${selectedService.durationMinutes} mins` : "—"}
            </span>
          </div>
          <div>
            <span className="text-[10px] uppercase text-ink-muted block">Format & Capacity</span>
            <span className="font-semibold text-ink capitalize">
              {selectedService
                ? selectedService.format === "group"
                  ? `Group (Max ${selectedService.maxCapacity || 1})`
                  : "1-on-1 Individual"
                : "—"}
            </span>
          </div>
          <div>
            <span className="text-[10px] uppercase text-ink-muted block">Default Detail URL</span>
            <span className="font-mono text-[10px] text-brand-purple truncate block">
              {selectedService ? `/therapies/${selectedService.slug}` : "—"}
            </span>
          </div>
          <div>
            <span className="text-[10px] uppercase text-ink-muted block">Default Booking URL</span>
            <span className="font-mono text-[10px] text-brand-purple truncate block">
              {selectedService ? `/book/${selectedService.slug}` : "—"}
            </span>
          </div>
        </div>
      </div>

      {/* Text Fields */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="space-y-1.5">
          <label className="block font-semibold text-ink">Badge</label>
          <input
            type="text"
            aria-label="Featured Service Badge"
            value={siteContent.featuredServiceBadge ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, featuredServiceBadge: e.target.value })
            }
            placeholder="Optional badge label"
            className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light text-ink"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block font-semibold text-ink">Location</label>
          <input
            type="text"
            aria-label="Featured Service Location"
            value={siteContent.featuredServiceLocation ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, featuredServiceLocation: e.target.value })
            }
            placeholder="e.g. Pondicherry, India"
            className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light text-ink"
          />
        </div>

        <div className="md:col-span-2 space-y-1.5">
          <label className="block font-semibold text-ink">Heading</label>
          <input
            type="text"
            aria-label="Featured Service Heading"
            value={siteContent.featuredServiceHeading ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, featuredServiceHeading: e.target.value })
            }
            placeholder="Service heading"
            className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light text-ink text-sm font-serif"
          />
        </div>

        <div className="md:col-span-2 space-y-1.5">
          <label className="block font-semibold text-ink">Description</label>
          <textarea
            rows={3}
            aria-label="Featured Service Description"
            value={siteContent.featuredServiceDescription ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, featuredServiceDescription: e.target.value })
            }
            placeholder="Concise description of the featured service"
            className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light text-ink"
          />
        </div>
      </div>

      {/* Image Upload + Alt Text */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start text-xs">
        <div className="md:col-span-4 space-y-2">
          <label className="block font-semibold text-ink">Image Preview</label>
          <div className="aspect-[4/3] rounded-xl overflow-hidden border border-dashed border-ink-border bg-canvas-light flex items-center justify-center">
            {siteContent.featuredServiceImageUrl ? (
              <img
                src={siteContent.featuredServiceImageUrl}
                alt={siteContent.featuredServiceImageAlt || "Featured service"}
                className="w-full h-full object-cover"
              />
            ) : (
              <ImageIcon className="w-8 h-8 text-ink-muted" />
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleImageUpload}
          />
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="w-full text-xs gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{uploading ? "Uploading..." : "Upload / Replace Image"}</span>
          </Button>
        </div>

        <div className="md:col-span-8 space-y-3">
          <div className="space-y-1">
            <label className="block font-semibold text-ink">Image URL</label>
            <input
              type="text"
              aria-label="Featured Service Image URL"
              value={siteContent.featuredServiceImageUrl ?? ""}
              onChange={(e) =>
                setSiteContent({ ...siteContent, featuredServiceImageUrl: e.target.value })
              }
              placeholder="/uploads/..."
              className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light font-mono text-[11px]"
            />
          </div>
          <div className="space-y-1">
            <label className="block font-semibold text-ink">Image Alt Text</label>
            <input
              type="text"
              aria-label="Featured Service Image Alt Text"
              value={siteContent.featuredServiceImageAlt ?? ""}
              onChange={(e) =>
                setSiteContent({ ...siteContent, featuredServiceImageAlt: e.target.value })
              }
              placeholder="Descriptive alt text for accessibility"
              className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light"
            />
          </div>
        </div>
      </div>

      {/* Highlights List */}
      <div className="space-y-3 text-xs border-t border-ink-border/60 pt-4">
        <div className="flex items-center justify-between">
          <label className="font-semibold text-ink">
            Highlights ({highlights.length})
          </label>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            aria-label="New highlight"
            value={newHighlight}
            onChange={(e) => setNewHighlight(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addHighlight();
              }
            }}
            placeholder="Add a highlight point..."
            className="flex-1 px-3 py-2 rounded-lg border border-ink-border bg-canvas-light"
          />
          <Button variant="outline" size="sm" type="button" onClick={addHighlight} className="gap-1">
            <Plus className="w-3.5 h-3.5" />
            <span>Add Highlight</span>
          </Button>
        </div>

        {highlights.length === 0 ? (
          <p className="text-ink-muted italic py-2">
            No highlights configured. Leaving this empty hides the highlights list on the public homepage.
          </p>
        ) : (
          <div className="space-y-2">
            {highlights.map((item, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  value={item}
                  onChange={(e) => updateHighlight(idx, e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-ink-border bg-white text-xs"
                />
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveHighlight(idx, -1)}
                  aria-label="Move highlight up"
                  className="p-1.5 rounded border border-ink-border disabled:opacity-30"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === highlights.length - 1}
                  onClick={() => moveHighlight(idx, 1)}
                  aria-label="Move highlight down"
                  className="p-1.5 rounded border border-ink-border disabled:opacity-30"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeHighlight(idx)}
                  aria-label="Delete highlight"
                  className="p-1.5 rounded border border-rose-200 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Primary & Secondary Buttons */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs border-t border-ink-border/60 pt-4">
        <div className="p-3.5 rounded-xl bg-canvas-light border border-ink-border/60 space-y-2">
          <span className="font-semibold text-brand-orange block uppercase tracking-wider text-[11px]">
            Primary Button
          </span>
          <input
            type="text"
            aria-label="Featured Primary Button Label"
            value={siteContent.featuredServicePrimaryLabel ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, featuredServicePrimaryLabel: e.target.value })
            }
            placeholder="e.g. View Service Details"
            className="w-full px-3 py-1.5 rounded-lg border border-ink-border bg-white"
          />
          <input
            type="text"
            aria-label="Featured Primary Button Link"
            value={siteContent.featuredServicePrimaryLink ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, featuredServicePrimaryLink: e.target.value })
            }
            placeholder={selectedService ? `/therapies/${selectedService.slug}` : "/therapies"}
            className="w-full px-3 py-1.5 rounded-lg border border-ink-border bg-white font-mono text-[11px]"
          />
        </div>

        <div className="p-3.5 rounded-xl bg-canvas-light border border-ink-border/60 space-y-2">
          <span className="font-semibold text-brand-purple block uppercase tracking-wider text-[11px]">
            Secondary Button
          </span>
          <input
            type="text"
            aria-label="Featured Secondary Button Label"
            value={siteContent.featuredServiceSecondaryLabel ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, featuredServiceSecondaryLabel: e.target.value })
            }
            placeholder="e.g. Book Appointment"
            className="w-full px-3 py-1.5 rounded-lg border border-ink-border bg-white"
          />
          <input
            type="text"
            aria-label="Featured Secondary Button Link"
            value={siteContent.featuredServiceSecondaryLink ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, featuredServiceSecondaryLink: e.target.value })
            }
            placeholder={selectedService ? `/book/${selectedService.slug}` : "/book"}
            className="w-full px-3 py-1.5 rounded-lg border border-ink-border bg-white font-mono text-[11px]"
          />
        </div>
      </div>

      {/* Live Preview */}
      {showPreview && (
        <div className="rounded-2xl overflow-hidden border border-ink-border">
          {isVisible && selectedService ? (
            <FlagshipProgrammesPreview initialOfferings={offerings} siteContent={siteContent} />
          ) : (
            <div className="p-8 text-center text-xs text-ink-muted bg-canvas-light">
              {!isVisible
                ? "Section is disabled and hidden from the public homepage."
                : "Select a published service above to preview this section."}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-ink-border/50">
        <Button variant="outline" size="sm" type="button" disabled={savingDraft} onClick={onSaveDraft}>
          {savingDraft ? "Saving Draft..." : "Save Draft"}
        </Button>
        <Button
          variant="primary"
          size="sm"
          type="button"
          disabled={savingContent}
          onClick={onPublish}
          className="gap-1.5 bg-brand-orange hover:bg-brand-orangeHover text-white"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{savingContent ? "Publishing..." : "Publish Featured Service"}</span>
        </Button>
      </div>
    </div>
  );
}

export function EyeCareClarityCmsEditor({
  siteContent,
  setSiteContent,
  savingContent,
  savingDraft,
  onSaveDraft,
  onPublish,
  showToast,
}: Omit<SectionEditorProps, "offerings">) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");

  const isVisible = siteContent.perspectiveVisible !== false;
  const features: PerspectiveFeature[] = Array.isArray(siteContent.perspectiveFeatures)
    ? siteContent.perspectiveFeatures
    : [];
  const hasVisibleContent = Boolean(
    (siteContent.perspectiveBadge || "").trim() ||
      (siteContent.perspectiveHeading || "").trim() ||
      (siteContent.perspectiveDescription || "").trim() ||
      (siteContent.perspectiveImageUrl || "").trim() ||
      (siteContent.perspectiveCtaText || "").trim() ||
      features.some((f) => f && (f.title.trim() || f.description.trim()))
  );
  const actuallyVisible = isVisible && hasVisibleContent;
  const visibilityBadgeLabel = actuallyVisible
    ? "Visible on Homepage"
    : !isVisible
    ? "Hidden (Disabled)"
    : "Hidden (Empty)";

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadCmsImage(file);
      setSiteContent({ ...siteContent, perspectiveImageUrl: url });
      showToast("Eye Care & Clarity image uploaded!");
    } catch (err) {
      alert(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const addFeature = () => {
    const title = newTitle.trim();
    const description = newDescription.trim();
    if (!title && !description) return;
    setSiteContent({
      ...siteContent,
      perspectiveFeatures: [...features, { title, description }],
    });
    setNewTitle("");
    setNewDescription("");
  };

  const updateFeature = (index: number, patch: Partial<PerspectiveFeature>) => {
    const next = [...features];
    next[index] = { ...next[index], ...patch };
    setSiteContent({ ...siteContent, perspectiveFeatures: next });
  };

  const removeFeature = (index: number) => {
    setSiteContent({
      ...siteContent,
      perspectiveFeatures: features.filter((_, i) => i !== index),
    });
  };

  const moveFeature = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= features.length) return;
    const next = [...features];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setSiteContent({ ...siteContent, perspectiveFeatures: next });
  };

  return (
    <div
      id="cms-eye-care-clarity"
      className="bg-white p-6 rounded-2xl border border-ink-border shadow-subtle space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-serif text-lg font-medium text-ink">Eye Care &amp; Clarity</h3>
            <Badge variant={actuallyVisible ? "success" : "warning"} className="text-[10px]">
              {visibilityBadgeLabel}
            </Badge>
          </div>
          <p className="text-xs text-ink-muted mt-1">
            Control the methodology perspective section, feature cards, image, and call-to-action button. Empty fields and empty feature lists are preserved.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setSiteContent({
                ...siteContent,
                perspectiveVisible: !isVisible,
              })
            }
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
              isVisible
                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                : "border-ink-border bg-canvas-light text-ink-muted"
            }`}
          >
            {isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{isVisible ? "Enabled" : "Disabled"}</span>
          </button>

          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="text-xs"
          >
            {showPreview ? "Hide Preview" : "Preview Section"}
          </Button>
        </div>
      </div>

      {/* Text Fields */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="space-y-1.5">
          <label className="block font-semibold text-ink">Badge</label>
          <input
            type="text"
            aria-label="Eye Care Badge"
            value={siteContent.perspectiveBadge ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, perspectiveBadge: e.target.value })
            }
            placeholder="Optional badge label"
            className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light text-ink"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block font-semibold text-ink">Heading</label>
          <input
            type="text"
            aria-label="Eye Care Heading"
            value={siteContent.perspectiveHeading ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, perspectiveHeading: e.target.value })
            }
            placeholder="Section heading"
            className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light text-ink font-serif text-sm"
          />
        </div>

        <div className="md:col-span-2 space-y-1.5">
          <label className="block font-semibold text-ink">Description</label>
          <textarea
            rows={3}
            aria-label="Eye Care Description"
            value={siteContent.perspectiveDescription ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, perspectiveDescription: e.target.value })
            }
            placeholder="Concise description"
            className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light text-ink"
          />
        </div>
      </div>

      {/* Image Upload + Alt Text */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start text-xs">
        <div className="md:col-span-4 space-y-2">
          <label className="block font-semibold text-ink">Image Preview</label>
          <div className="aspect-[4/3] rounded-xl overflow-hidden border border-dashed border-ink-border bg-canvas-light flex items-center justify-center">
            {siteContent.perspectiveImageUrl ? (
              <img
                src={siteContent.perspectiveImageUrl}
                alt={siteContent.perspectiveImageAlt || "Eye Care & Clarity"}
                className="w-full h-full object-cover"
              />
            ) : (
              <ImageIcon className="w-8 h-8 text-ink-muted" />
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleImageUpload}
          />
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="w-full text-xs gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{uploading ? "Uploading..." : "Upload / Replace Image"}</span>
          </Button>
        </div>

        <div className="md:col-span-8 space-y-3">
          <div className="space-y-1">
            <label className="block font-semibold text-ink">Image URL</label>
            <input
              type="text"
              aria-label="Eye Care Image URL"
              value={siteContent.perspectiveImageUrl ?? ""}
              onChange={(e) =>
                setSiteContent({ ...siteContent, perspectiveImageUrl: e.target.value })
              }
              placeholder="/images/methodology-eye-care.webp"
              className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light font-mono text-[11px]"
            />
          </div>
          <div className="space-y-1">
            <label className="block font-semibold text-ink">Image Alt Text</label>
            <input
              type="text"
              aria-label="Eye Care Image Alt Text"
              value={siteContent.perspectiveImageAlt ?? ""}
              onChange={(e) =>
                setSiteContent({ ...siteContent, perspectiveImageAlt: e.target.value })
              }
              placeholder="Descriptive alt text for accessibility"
              className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light"
            />
          </div>
        </div>
      </div>

      {/* Feature Cards List */}
      <div className="space-y-3 text-xs border-t border-ink-border/60 pt-4">
        <label className="font-semibold text-ink block">
          Feature Cards ({features.length})
        </label>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
          <input
            type="text"
            aria-label="New feature title"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Feature title..."
            className="md:col-span-4 px-3 py-2 rounded-lg border border-ink-border bg-canvas-light"
          />
          <input
            type="text"
            aria-label="New feature description"
            value={newDescription}
            onChange={(e) => setNewDescription(e.target.value)}
            placeholder="Feature description..."
            className="md:col-span-6 px-3 py-2 rounded-lg border border-ink-border bg-canvas-light"
          />
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={addFeature}
            className="md:col-span-2 gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </Button>
        </div>

        {features.length === 0 ? (
          <p className="text-ink-muted italic py-2">
            No feature cards configured. Deleting all cards persists an empty list and defaults will not reappear.
          </p>
        ) : (
          <div className="space-y-2.5">
            {features.map((feat, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl border border-ink-border bg-canvas-light/40 flex flex-col md:flex-row gap-2 items-start md:items-center"
              >
                <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-2 w-full">
                  <input
                    type="text"
                    value={feat.title}
                    onChange={(e) => updateFeature(idx, { title: e.target.value })}
                    placeholder="Title"
                    className="px-3 py-1.5 rounded-lg border border-ink-border bg-white text-xs font-semibold"
                  />
                  <input
                    type="text"
                    value={feat.description}
                    onChange={(e) => updateFeature(idx, { description: e.target.value })}
                    placeholder="Description"
                    className="px-3 py-1.5 rounded-lg border border-ink-border bg-white text-xs"
                  />
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveFeature(idx, -1)}
                    aria-label="Move feature up"
                    className="p-1.5 rounded border border-ink-border bg-white disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === features.length - 1}
                    onClick={() => moveFeature(idx, 1)}
                    aria-label="Move feature down"
                    className="p-1.5 rounded border border-ink-border bg-white disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFeature(idx)}
                    aria-label="Delete feature"
                    className="p-1.5 rounded border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* CTA Label & Destination */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs border-t border-ink-border/60 pt-4">
        <div className="space-y-1">
          <label className="block font-semibold text-ink">CTA Label</label>
          <input
            type="text"
            aria-label="Eye Care CTA Label"
            value={siteContent.perspectiveCtaText ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, perspectiveCtaText: e.target.value })
            }
            placeholder="e.g. About Our Approach"
            className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light"
          />
        </div>
        <div className="space-y-1">
          <label className="block font-semibold text-ink">CTA Destination</label>
          <input
            type="text"
            aria-label="Eye Care CTA Link"
            value={siteContent.perspectiveCtaLink ?? ""}
            onChange={(e) =>
              setSiteContent({ ...siteContent, perspectiveCtaLink: e.target.value })
            }
            placeholder="/about"
            className="w-full px-3 py-2 rounded-xl border border-ink-border bg-canvas-light font-mono text-[11px]"
          />
        </div>
      </div>

      {/* Live Preview */}
      {showPreview && (
        <div className="rounded-2xl overflow-hidden border border-ink-border">
          {isVisible ? (
            <MethodologyPerspective siteContent={siteContent} />
          ) : (
            <div className="p-8 text-center text-xs text-ink-muted bg-canvas-light">
              Section is disabled and hidden from the public homepage.
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-ink-border/50">
        <Button variant="outline" size="sm" type="button" disabled={savingDraft} onClick={onSaveDraft}>
          {savingDraft ? "Saving Draft..." : "Save Draft"}
        </Button>
        <Button
          variant="primary"
          size="sm"
          type="button"
          disabled={savingContent}
          onClick={onPublish}
          className="gap-1.5 bg-brand-orange hover:bg-brand-orangeHover text-white"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{savingContent ? "Publishing..." : "Publish Eye Care & Clarity"}</span>
        </Button>
      </div>
    </div>
  );
}

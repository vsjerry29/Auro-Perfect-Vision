"use client";

import React, { useEffect, useRef, useState } from "react";
import { Eye, Image as ImageIcon } from "lucide-react";

interface SafeImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackClassName?: string;
  fallbackLabel?: string;
  loading?: "lazy" | "eager";
}

function isValidImageSrc(src?: string | null): src is string {
  if (!src || typeof src !== "string") return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith("/") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("data:image/")
  );
}

export function SafeImage({
  src,
  alt,
  className = "w-full h-full object-cover",
  fallbackClassName = "",
  fallbackLabel,
  loading = "lazy",
}: SafeImageProps) {
  const [failed, setFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth === 0) {
      setFailed(true);
    }
  }, [src]);

  if (!isValidImageSrc(src) || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`w-full h-full bg-gradient-to-br from-brand-lavender via-[#F5F2FB] to-[#FFF6EE] flex flex-col items-center justify-center p-4 text-center select-none ${fallbackClassName}`}
      >
        <div className="w-10 h-10 rounded-full bg-white/90 border border-brand-purple/20 flex items-center justify-center mb-2 shadow-sm">
          {fallbackLabel ? (
            <Eye className="w-5 h-5 text-brand-purple" />
          ) : (
            <ImageIcon className="w-5 h-5 text-brand-purple/70" />
          )}
        </div>
        <span className="font-sora text-[11px] font-semibold text-brand-purple/80 line-clamp-2 max-w-[180px]">
          {fallbackLabel || "Auro Perfect Vision"}
        </span>
      </div>
    );
  }

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      className={className}
      loading={loading}
      onError={() => setFailed(true)}
    />
  );
}

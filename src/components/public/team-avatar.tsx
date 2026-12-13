"use client";

import React, { useEffect, useState } from "react";
import { UserCheck } from "lucide-react";

interface TeamAvatarProps {
  src?: string | null;
  name: string;
  className?: string;
  imgClassName?: string;
  showIcon?: boolean;
}

export function getInitials(name: string): string {
  const clean = (name || "")
    .replace(/^(Dr|Mr|Mrs|Ms|Miss|Prof)\.?\s+/i, "")
    .trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AP";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function isValidAvatarSrc(src?: string | null): src is string {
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

export function TeamAvatar({
  src,
  name,
  className = "w-24 h-24 rounded-2xl",
  imgClassName = "w-full h-full object-cover",
  showIcon = true,
}: TeamAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const validSrc = isValidAvatarSrc(src) && !failed;

  return (
    <div
      className={`overflow-hidden shrink-0 border-2 border-brand-purple/20 shadow-sm bg-brand-lavender/50 flex items-center justify-center ${className}`}
      aria-label={name}
    >
      {validSrc ? (
        <img
          src={src}
          alt={name}
          className={imgClassName}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="flex flex-col items-center justify-center text-brand-purple select-none">
          {showIcon && <UserCheck className="w-6 h-6 text-brand-orange mb-0.5" />}
          <span className="font-sora text-sm font-bold tracking-wider">
            {getInitials(name)}
          </span>
        </div>
      )}
    </div>
  );
}

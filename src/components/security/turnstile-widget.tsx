"use client";

import React, { useEffect, useRef, useState } from "react";
import { ShieldCheck, AlertCircle } from "lucide-react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          action?: string;
          theme?: "light" | "dark" | "auto";
          size?: "normal" | "compact" | "flexible";
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: (errCode?: string) => void;
        }
      ) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

interface TurnstileWidgetProps {
  action: "general_appointment" | "service_booking" | "contact";
  onVerify: (token: string) => void;
  onExpire?: () => void;
  onError?: (message: string) => void;
  resetSignal?: number;
}

const DEFAULT_SITE_KEY = "0x4AAAAAAGwWlbJZJNpo_G6q";

export function TurnstileWidget({
  action,
  onVerify,
  onExpire,
  onError,
  resetSignal = 0,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [scriptLoaded, setScriptLoaded] = useState(false);
  const [widgetError, setWidgetError] = useState<string | null>(null);

  const siteKey =
    (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim() || DEFAULT_SITE_KEY;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.turnstile) {
      setScriptLoaded(true);
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="challenges.cloudflare.com/turnstile/v0/api.js"]'
    );
    if (existing) {
      const onLoad = () => setScriptLoaded(true);
      existing.addEventListener("load", onLoad);
      return () => existing.removeEventListener("load", onLoad);
    }

    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = () => setScriptLoaded(true);
    script.onerror = () => {
      const msg = "Could not load human verification widget. Please check your connection.";
      setWidgetError(msg);
      onError?.(msg);
    };
    document.head.appendChild(script);
  }, []);

  useEffect(() => {
    if (!scriptLoaded || !window.turnstile || !containerRef.current) return;

    if (widgetIdRef.current) {
      try {
        window.turnstile.remove(widgetIdRef.current);
      } catch {}
      widgetIdRef.current = null;
    }

    setWidgetError(null);
    const id = window.turnstile.render(containerRef.current, {
      sitekey: siteKey,
      action,
      theme: "light",
      size: "flexible",
      callback: (token: string) => {
        setWidgetError(null);
        onVerify(token);
      },
      "expired-callback": () => {
        onVerify("");
        onExpire?.();
      },
      "error-callback": () => {
        const msg = "Human verification failed. Please retry.";
        setWidgetError(msg);
        onVerify("");
        onError?.(msg);
      },
    });
    widgetIdRef.current = id;

    return () => {
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }
    };
  }, [scriptLoaded, siteKey, action]);

  useEffect(() => {
    if (resetSignal > 0 && widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {}
    }
  }, [resetSignal]);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 text-[11px] font-inter font-medium text-brand-secondary">
        <ShieldCheck className="w-3.5 h-3.5 text-brand-purple shrink-0" />
        <span>Security verification</span>
      </div>
      <div ref={containerRef} className="min-h-[65px]" />
      {widgetError && (
        <div className="flex items-center gap-1.5 text-xs text-rose-700 font-inter">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{widgetError}</span>
        </div>
      )}
    </div>
  );
}

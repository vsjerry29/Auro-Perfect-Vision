import "server-only";
import crypto from "crypto";
import { isMySQLConfigured, execute, query } from "./mysql";
import { initMySQLSchema } from "./mysql-schema";
import { isTestMode } from "./storage-engine";

export type TurnstileExpectedAction =
  | "general_appointment"
  | "service_booking"
  | "contact";

export interface TurnstileVerificationResult {
  valid: boolean;
  error?: string;
  code?:
    | "MISSING_TOKEN"
    | "MISSING_SECRET"
    | "REPLAYED_TOKEN"
    | "INVALID_TOKEN"
    | "ACTION_MISMATCH"
    | "HOSTNAME_MISMATCH"
    | "VERIFICATION_UNAVAILABLE";
  hostname?: string;
  action?: string;
}

const globalTurnstile = globalThis as typeof globalThis & {
  __apvUsedTurnstileTokens?: Set<string>;
};

function getUsedTokensSet(): Set<string> {
  if (!globalTurnstile.__apvUsedTurnstileTokens) {
    globalTurnstile.__apvUsedTurnstileTokens = new Set();
  }
  return globalTurnstile.__apvUsedTurnstileTokens;
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function getAllowedHostnames(): string[] {
  const configured = (process.env.TURNSTILE_HOSTNAMES || "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  if (configured.length > 0) {
    return configured;
  }

  if (process.env.NODE_ENV === "production") {
    return ["auroperfectvision.com", "www.auroperfectvision.com"];
  }

  return ["localhost", "127.0.0.1", "auroperfectvision.com", "www.auroperfectvision.com"];
}

async function isTokenAlreadyUsed(tokenHash: string): Promise<boolean> {
  const memSet = getUsedTokensSet();
  if (memSet.has(tokenHash)) return true;

  if (isMySQLConfigured() && !isTestMode()) {
    try {
      await initMySQLSchema();
      const rows = await query<{ token_hash: string }>(
        "SELECT token_hash FROM turnstile_used_tokens WHERE token_hash = ? LIMIT 1",
        [tokenHash]
      );
      if (rows.length > 0) {
        memSet.add(tokenHash);
        return true;
      }
    } catch {
      // Fail-safe: continue
    }
  }
  return false;
}

async function markTokenUsed(tokenHash: string): Promise<void> {
  getUsedTokensSet().add(tokenHash);
  if (isMySQLConfigured() && !isTestMode()) {
    try {
      await initMySQLSchema();
      if (Math.random() < 0.02) {
        await execute(
          "DELETE FROM turnstile_used_tokens WHERE created_at < DATE_SUB(NOW(), INTERVAL 1 DAY)"
        ).catch(() => {});
      }
      await execute(
        "INSERT IGNORE INTO turnstile_used_tokens (token_hash, created_at) VALUES (?, NOW())",
        [tokenHash]
      );
    } catch {
      // Non-fatal if DB insert fails after memory set update
    }
  }
}

export async function verifyTurnstileToken(input: {
  token: string | undefined | null;
  expectedAction: TurnstileExpectedAction;
  remoteIp?: string;
}): Promise<TurnstileVerificationResult> {
  const token = typeof input.token === "string" ? input.token.trim() : "";
  if (!token || token.length > 2048) {
    return {
      valid: false,
      code: "MISSING_TOKEN",
      error: "Please complete the human verification check before submitting.",
    };
  }

  const tokenHash = hashToken(token);
  if (await isTokenAlreadyUsed(tokenHash)) {
    return {
      valid: false,
      code: "REPLAYED_TOKEN",
      error: "Verification token has already been used. Please retry the verification check.",
    };
  }

  // In automated test mode (never allowed in production), validate deterministic test tokens
  if (isTestMode() && process.env.NODE_ENV !== "production") {
    if (token.startsWith(`TEST_VALID_${input.expectedAction}`)) {
      await markTokenUsed(tokenHash);
      return {
        valid: true,
        action: input.expectedAction,
        hostname: "localhost",
      };
    }
    if (token === "TEST_OUTAGE") {
      return {
        valid: false,
        code: "VERIFICATION_UNAVAILABLE",
        error: "Verification service is temporarily unavailable. Please try again in a moment.",
      };
    }
    if (token === "TEST_WRONG_HOSTNAME") {
      return {
        valid: false,
        code: "HOSTNAME_MISMATCH",
        error: "Verification failed hostname validation.",
      };
    }
    if (token.startsWith("TEST_VALID_")) {
      return {
        valid: false,
        code: "ACTION_MISMATCH",
        error: "Verification action mismatch. Please refresh and try again.",
      };
    }
    return {
      valid: false,
      code: "INVALID_TOKEN",
      error: "Human verification failed. Please complete the check and try again.",
    };
  }

  const secret = (process.env.TURNSTILE_SECRET || process.env.TURNSTILE_SECRET_KEY || "").trim();
  if (!secret || secret.includes("placeholder")) {
    console.warn("[Turnstile] Missing TURNSTILE_SECRET in environment");
    return {
      valid: false,
      code: "MISSING_SECRET",
      error: "Security verification is not configured on this server. Please contact the clinic.",
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const formBody = new URLSearchParams();
    formBody.set("secret", secret);
    formBody.set("response", token);
    if (input.remoteIp && input.remoteIp !== "unknown") {
      formBody.set("remoteip", input.remoteIp);
    }

    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody.toString(),
      signal: controller.signal,
    });

    if (!res.ok) {
      console.error("[Turnstile] Siteverify HTTP error", { status: res.status });
      return {
        valid: false,
        code: "VERIFICATION_UNAVAILABLE",
        error: "Verification service returned an error. Please retry.",
      };
    }

    const data = (await res.json()) as {
      success?: boolean;
      hostname?: string;
      action?: string;
      "error-codes"?: string[];
    };

    console.info("[Turnstile] Siteverify response", {
      success: Boolean(data.success),
      errorCodes: data["error-codes"] || [],
      hostname: data.hostname || null,
      action: data.action || null,
      expectedAction: input.expectedAction,
    });

    if (!data.success) {
      return {
        valid: false,
        code: "INVALID_TOKEN",
        error: "Verification check expired or failed. Please try again.",
      };
    }

    const allowedHosts = getAllowedHostnames();
    const returnedHost = (data.hostname || "").toLowerCase();
    if (!returnedHost || !allowedHosts.includes(returnedHost)) {
      return {
        valid: false,
        code: "HOSTNAME_MISMATCH",
        hostname: returnedHost,
        error: "Verification failed domain check. Please reload the page and try again.",
      };
    }

    if (data.action !== input.expectedAction) {
      return {
        valid: false,
        code: "ACTION_MISMATCH",
        action: data.action,
        error: "Verification action mismatch. Please reload the page and try again.",
      };
    }

    await markTokenUsed(tokenHash);
    return {
      valid: true,
      hostname: returnedHost,
      action: data.action,
    };
  } catch {
    return {
      valid: false,
      code: "VERIFICATION_UNAVAILABLE",
      error: "Could not reach verification service. Please check your connection and try again.",
    };
  } finally {
    clearTimeout(timeout);
  }
}

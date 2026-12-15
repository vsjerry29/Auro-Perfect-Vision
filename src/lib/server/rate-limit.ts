import "server-only";
import { isMySQLConfigured, execute, query } from "./mysql";
import { initMySQLSchema } from "./mysql-schema";
import { isTestMode } from "./storage-engine";

interface MemoryBucket {
  count: number;
  resetAt: number;
}

const globalRateLimits = globalThis as typeof globalThis & {
  __apvRateLimits?: Map<string, MemoryBucket>;
};

function getRateLimitMap(): Map<string, MemoryBucket> {
  if (!globalRateLimits.__apvRateLimits) {
    globalRateLimits.__apvRateLimits = new Map();
  }
  return globalRateLimits.__apvRateLimits;
}

/**
 * Extracts client IP safely, preferring Hostinger/reverse-proxy `x-real-ip`
 * or the rightmost/trusted `x-forwarded-for` entry to resist client-side spoofing.
 */
export function getVerifiedClientIp(request: Request): string {
  const realIp = (request.headers.get("x-real-ip") || "").trim();
  if (realIp && /^[a-fA-F0-9:.]{3,45}$/.test(realIp)) {
    return realIp;
  }

  const forwarded = (request.headers.get("x-forwarded-for") || "").trim();
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((p) => p.trim())
      .filter((p) => /^[a-fA-F0-9:.]{3,45}$/.test(p));
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
  }

  return "unknown";
}

export async function checkAndConsumeRateLimit(input: {
  key: string;
  maxAttempts: number;
  windowSeconds: number;
}): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const { key, maxAttempts, windowSeconds } = input;

  if (isMySQLConfigured() && !isTestMode()) {
    try {
      await initMySQLSchema();
      await execute(
        `INSERT INTO rate_limits (rate_key, hit_count, reset_at)
         VALUES (?, 1, DATE_ADD(NOW(), INTERVAL ? SECOND))
         ON DUPLICATE KEY UPDATE
           hit_count = IF(reset_at < NOW(), 1, hit_count + 1),
           reset_at = IF(reset_at < NOW(), DATE_ADD(NOW(), INTERVAL ? SECOND), reset_at)`,
        [key, windowSeconds, windowSeconds]
      );
      const rows = await query<{ hit_count: number; seconds_left: number }>(
        "SELECT hit_count, GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), reset_at)) AS seconds_left FROM rate_limits WHERE rate_key = ? LIMIT 1",
        [key]
      );
      if (rows.length > 0) {
        const count = Number(rows[0].hit_count || 1);
        const secondsLeft = Number(rows[0].seconds_left || windowSeconds);
        return {
          allowed: count <= maxAttempts,
          remaining: Math.max(0, maxAttempts - count),
          retryAfterSeconds: count > maxAttempts ? secondsLeft : 0,
        };
      }
    } catch {
      // Fall through to memory bucket on transient error
    }
  }

  const map = getRateLimitMap();
  const now = Date.now();
  const existing = map.get(key);
  if (!existing || existing.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { allowed: true, remaining: maxAttempts - 1, retryAfterSeconds: 0 };
  }

  existing.count += 1;
  map.set(key, existing);
  const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  return {
    allowed: existing.count <= maxAttempts,
    remaining: Math.max(0, maxAttempts - existing.count),
    retryAfterSeconds: existing.count > maxAttempts ? retryAfterSeconds : 0,
  };
}

export function isRequestTooLarge(request: Request, maxBytes = 65536): boolean {
  const lenHeader = request.headers.get("content-length");
  if (!lenHeader) return false;
  const parsed = Number(lenHeader);
  return Number.isFinite(parsed) && parsed > maxBytes;
}

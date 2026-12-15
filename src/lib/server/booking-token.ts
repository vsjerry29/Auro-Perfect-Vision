import "server-only";
import crypto from "crypto";

function getTrackingSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  if (envSecret) return envSecret;
  if (process.env.NODE_ENV === "production") {
    return crypto.randomBytes(32).toString("hex");
  }
  return "apv-dev-tracking-secret";
}

export function createBookingTrackingToken(bookingReference: string): string {
  const ref = (bookingReference || "").trim().toUpperCase();
  return crypto
    .createHmac("sha256", getTrackingSecret())
    .update(`booking-track:${ref}`)
    .digest("hex")
    .slice(0, 32);
}

export function verifyBookingTrackingToken(
  bookingReference: string,
  token: string | null | undefined
): boolean {
  if (!token || typeof token !== "string") return false;
  const expected = createBookingTrackingToken(bookingReference);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(token.trim(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

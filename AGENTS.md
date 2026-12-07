<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# AURO PERFECT VISION — PERMANENT ENGINEERING, SECURITY & DEPLOYMENT POLICY

This repository powers the production healthcare web platform for **AURO Perfect Vision (Centre for Integral Vision)**, including public appointments, therapy bookings, patient EMR, CRM, payments, invoices, and staff authentication.

---

## 1. Dependency Maintenance Policy

- **Automated Monitoring**: `.github/dependabot.yml` checks npm dependencies and GitHub advisories daily and batches compatible non-security minor/patch updates cleanly. Major version bumps are ignored from auto-PRs until manually evaluated.
- **CI Enforcement**: `.github/workflows/ci.yml` runs on every push/PR to `main`, and `.github/workflows/security-audit.yml` runs daily at `03:00 UTC`. Builds with unresolved `High` or `Critical` vulnerabilities are blocked unless an explicit, time-bounded written exception is documented and approved.
- **Safe Upgrade Rules**:
  1. Never run `npm audit fix --force`.
  2. Never suppress or ignore advisories simply to pass CI.
  3. Always verify direct and transitive consumers with `npm ls` and `npm explain` before applying minimal overrides or compatible minor/patch updates.
  4. Keep `package-lock.json` synchronized and always verify `postinstall` (`node scripts/patch-next-trace.js`) runs cleanly.
  5. Document any vulnerability that lacks an upstream compatible patch.

## 2. Hostinger Node.js & MySQL Deployment Compatibility Checklist

Preserve full compatibility with Hostinger Node.js hosting + MySQL while avoiding Vercel-only or serverless-only lock-in:

- [ ] **Node.js Runtime**: Target Node.js `>=20.0.0` (matching `package.json` `engines`).
- [ ] **Build Command**: Keep `npm run build` (`next build --webpack`) and `postinstall` (`node scripts/patch-next-trace.js`) functional.
- [ ] **Start Command**: Keep `npm run start` (`next start`) working cleanly as a persistent Node process.
- [ ] **Environment Variables**: Verify `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` (or `DATABASE_URL`), `SESSION_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `ADMIN_NOTIFICATION_EMAIL`, `NEXT_PUBLIC_APP_URL`, and `CRON_SECRET`.
- [ ] **MySQL Pooling & Persistence**: `src/lib/server/mysql.ts` uses `mysql2/promise` connection pooling with parameterized `query()` / `execute()` and `withTransaction()`. Keep migrations backward-compatible and non-destructive.
- [ ] **File Storage & Uploads**: Preserve persistent local upload serving (`/uploads/:path*` -> `/api/uploads/[...path]`) and safe path validation.
- [ ] **Cron / Background Jobs**: Keep `/api/cron` protected by `CRON_SECRET` without relying on platform-proprietary workers.
- [ ] **Auth & Cookies**: Fail closed in production whenever MySQL staff accounts cannot be verified (`isActive === true` and `status === "active"`). Use `HttpOnly`, `SameSite`, SSL-aware `Secure` cookies in production.
- [ ] **Email Delivery**: Preserve Resend transactional dispatch (`src/lib/server/email.ts`) with safe HTML escaping and `notification_jobs` logging.

## 3. Security Hardening Standards

- **Zero Secrets in Code or Logs**: Never hardcode passwords/secrets or log `SESSION_SECRET`, API keys, password hashes, or sensitive clinical PHI/EMR notes.
- **Injection & Validation**: Use parameterized SQL queries exclusively; validate and sanitize all public/admin API inputs server-side.
- **Access Control & Clinical Immutability**: Enforce role checks (`super_admin`, `admin`, `therapist`) server-side, preserve therapist IDOR boundaries, and keep signed EMR SOAP notes immutable (amendments via audited addenda only).
- **Booking & Payment Integrity**: Enforce atomic InnoDB slot locking against double-booking, authoritative server-side INR pricing, and separate booking approval from payment confirmation.

## 4. Safe Release Workflow

For every change:
1. Check security, MySQL, and Hostinger compatibility impacts.
2. Run `npm run typecheck`, `npx tsx scripts/tests/regression-suite.ts`, and `npm audit --audit-level=high`.
3. Run one clean `npm run build` (`next build --webpack`) and smoke test `npm run start`.
4. Commit and push verified code to `main`.
5. **Never automatically deploy to Hostinger unless explicitly requested**, and never claim live server/DB outcomes from local-only mocks.

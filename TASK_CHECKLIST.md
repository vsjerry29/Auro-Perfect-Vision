# Auro Perfect Vision — Completion Task Checklist

## TASK 1 — Complete category management
- [x] Validate category reassignment on the server (must be an existing persistent category or `Uncategorized`, reject invalid/self/empty targets).
- [x] Ensure `Uncategorized` is a real, persistent category in MySQL (`service_categories`) and in-memory fallback.
- [x] Prevent deletion or renaming of `Uncategorized` through both UI and API (400 error).
- [x] Prevent invalid, duplicate, and orphaned category assignments on both category mutations and offering save/update.
- [x] Synchronize all admin category dropdowns and filters (replaced hardcoded `<option>` filter list in `src/app/admin/offerings/page.tsx`).
- [x] Respect saved category ordering (`sort_order ASC, name ASC`) throughout the public website.
- [x] Ensure category mutations (create, rename, reorder, delete+reassign) are transactional in MySQL.
- [x] Preserve existing services, bookings, and invoices.

## TASK 2 — Fix public service catalogue and navigation
- [x] Remove all remaining hardcoded category arrays (`therapies-catalogue-view.tsx`, etc.).
- [x] Fetch actual categories and published services from MySQL via `/api/public/content` and SSR props.
- [x] Show only categories with published services publicly.
- [x] Display accurate counts and category ordering.
- [x] Keep desktop navigation, mobile navigation, homepage, catalogue, and booking synchronized (dynamic count in mobile drawer instead of hardcoded `6 Services`).
- [x] Remove production demo-data fallbacks, including client-side initial data in `src/lib/store/index.tsx`.
- [x] Never restore deleted services when the database returns an empty array.
- [x] Ensure unpublished services cannot be accessed or booked publicly.
- [x] Display appropriate empty and error states in public catalogue & store-backed components.

## TASK 3 — Build the Featured Service CMS editor
- [x] Create dedicated section under Website Editor → Homepage → Featured Service (`src/components/admin/homepage-cms-sections.tsx` mounted in `src/app/admin/cms/page.tsx`).
- [x] Enable/disable toggle, published service selector, badge, heading, description, image upload/replace + alt text, location, highlights (add/edit/delete/reorder), primary & secondary button labels/links, preview, save drafts, publish.
- [x] Automatically derive duration, format, capacity, and default booking links from the selected service.
- [x] Fix `src/components/public/flagship-programmes-preview.tsx` to remove hardcoded badge, `Small Cohort (12 Max)`, old retreat inclusions, hardcoded retreat image, `Dec 5 – Dec 11, 2026`, `4 Seats Left`, `Reserve Retreat Seat`, and old retreat URLs.
- [x] Do not select an arbitrary service when the configured service is unavailable.

## TASK 4 — Build the Eye Care & Clarity CMS editor
- [x] Create dedicated section under Website Editor → Homepage → Eye Care & Clarity (`src/components/admin/homepage-cms-sections.tsx` mounted in `src/app/admin/cms/page.tsx`).
- [x] Controls for section visibility, badge, heading, description, image upload/alt text, feature cards (add/edit/remove/reorder), CTA label/destination, preview, draft saving, publishing.
- [x] Use properly typed `SiteContent` and `PerspectiveFeature` properties instead of `Record<string, any>`.
- [x] Preserve intentionally empty fields and empty feature arrays (deleted defaults do not reappear).
- [x] Connect both CMS editors to the existing API, revision system, and MySQL persistence.

## TASK 5 — Mandatory acceptance testing
- [x] Isolated MySQL 9.1.0 DB-layer acceptance checks (6/6 passed: `scripts/tests/acceptance-categories-cms.ts`).
- [x] Live HTTP E2E production server acceptance checks (9/9 passed: `scripts/tests/e2e-live-acceptance.ts`) including server restart persistence and unauthorized 401 checks.
- [ ] Visual browser screenshot automation across desktop/mobile viewports (not executed in this CLI session — marked BLOCKED / unverified visually).
- [x] Existing bookings, invoices, EMR, and emails verified via full regression suite (56/56 passed).

## TASK 6 — Security and build verification
- [x] `npm audit --audit-level=moderate` — 0 vulnerabilities found.
- [x] `npm run typecheck` — 0 errors.
- [x] `npx tsx scripts/tests/regression-suite.ts` — 56/56 passed.
- [x] `npm run build` (`next build --webpack`) — succeeded (84 routes).

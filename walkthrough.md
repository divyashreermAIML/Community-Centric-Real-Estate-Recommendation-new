# Walkthrough & Verification Report — CivicRealms BLR Finalisation

# Security Summary

- **Authentication & Session Management:** Server-side `express-session` with `HttpOnly`, `SameSite`, `Secure` (production), and `Partitioned` flags; session IDs are regenerated on registration, login, and password change (`establishServerSession`). Short-lived HMAC-SHA256 Bearer tokens are bound to active server `sid` values and verified against the server session store (`src/server/authMiddleware.ts`). Passwords use `crypto.scrypt` with random 16-byte per-user salts and timing-safe comparison (`src/server/authStore.ts`).
- **Role-Based Access Control (RBAC) & Resource Isolation:** Administrative routes (`/api/admin/*`, `/api/properties/:id/verify`, `/api/properties/reset-demo`) strictly require `requireAuth` + `requireRole(['admin'])`. Property providers can only modify or delete listings matching `existing.ownerId === req.authUser.id` (`src/server/propertyStore.ts`) and cannot self-approve, publish, or override sample/verified provenance. Public catalog queries return only `is_published = true AND approval_status = 'approved' AND is_private = false`.
- **Supabase Row-Level Security (RLS) Design:** All database tables in migrations `001`–`003` define explicit RLS policies separating public approved reads, owner self-management, and admin/service-role authority. Because runtime Supabase credentials (`SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `DATABASE_URL`) are absent from the sandbox environment, live PostgreSQL RLS enforcement remains unexecuted here and must be verified against the target Supabase instance.
- **URL, Input & DoS Hardening (Applied During Finalisation):**
  - Added strict `sanitizeSafeImageUrl()` validation (`src/utils/imageUtils.ts`) permitting only normalized local `/images/...` paths (no traversal or `//`) and parsed `http:`/`https:` URLs without credentials; applied across client image resolution, `PanoramaViewer.tsx`, `PropertyModal.tsx`, and server-side `normalizeServerImageUrl()` + `sanitizePropertySpecsPayload()` (`src/server/propertyStore.ts`).
  - Hardened `POST /api/properties/:id/view` (`server.ts` & `src/server/preferencesStore.ts`) with strict property ID regex validation (`^[A-Za-z0-9_-]{3,80}$`), rejection of historical IDs, lookup confirmation before mutating view metrics, and a 5,000-entry map cap.
  - Enforced server-side string length and numeric bounds on property create/update payloads (`src/server/propertyStore.ts`).
- **CSRF & Rate Limiting:** All mutating `/api` endpoints validate `Origin`/`Referer` headers (`csrfProtectionMiddleware`), and `/api/auth/login`, `/api/auth/register`, and `/api/properties/:id/enquiries` enforce sliding-window rate limits (`HTTP 429`).
- **Dependency Audit Findings (`bun audit`):** One high-severity transitive advisory exists in `ws@8.22.1` via `@google/genai` (`GHSA-37g9-w4hg-h9qr`). `@google/genai` is listed in `package.json` but is not imported by runtime frontend or backend code; runtime WebSocket traffic is not exposed by the Express server.
- **Persistence Boundary Notice:** Seeker onboarding preferences, watchlists (`savedPropertyIds`), provider account classification, and view counts reside in `.data/user_preferences.json` (or `/tmp/creds-blr-data/user_preferences.json` in container runtime), making them ephemeral across Cloud Run container restarts until backed by a Supabase table.

## PoC Verification

- **Build & Type Checking:**
  - `npx tsc --noEmit` completed with exit code `0` (`0` TypeScript errors).
  - `npm run build` (`vite build`) completed cleanly, producing static assets in `dist/`.
- **Production Runtime Boot Verification:**
  - Started the production server directly with `PORT=3099 NODE_ENV=production node server.ts` on Node `v22.23.5`; verified `/api/health` returned `HTTP 200` (`{"status":"ok","phase":"phase-2-database","storageMode":"local-fallback","sessionStore":"file-session-store"}`) and `/` served `dist/index.html` with `HTTP 200`.
- **Automated Regression Verification (`test:finalisation`):**
  - Verified unsafe URL schemes (`javascript:alert(1)`, `data:text/html`, `//evil.example.com`, `/images/../etc/passwd`) are stripped or mapped to category fallback assets across both `imageUtils.ts` and `POST /api/properties`.
  - Verified canonical and legacy provider account classifications normalize cleanly in `preferencesStore.ts`.
  - Verified `POST /api/properties/:id/view` returns `HTTP 400` on invalid/historical IDs, `HTTP 404` on unknown IDs, and `HTTP 200` on existing catalog listings.
  - Verified `GET /api/admin/db/migration-sql` denies unauthenticated callers (`HTTP 401`) and returns ordered migrations `001`–`004` to authenticated admins (`HTTP 200`).

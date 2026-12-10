# EnterpriseX — Free-Tier Cloud Deployment Guide

## 1. Architecture Overview

- **Frontend (Vercel Hobby):** Next.js App Router (`frontend/`), serving UI pages and proxying browser `/api/v1/*` requests server-side via `frontend/src/app/api/v1/[...path]/route.ts` to the Render backend (`BACKEND_API_URL`). Same-origin proxying ensures `httpOnly` + `Secure` + `SameSite=Lax` auth cookies work cleanly across refreshes.
- **Backend + Internal Python + Embedded Worker (Render Free Web Service):** Single Docker container (`Dockerfile.render` + `scripts/start-render.sh`) running:
  - **Express API** bound to `0.0.0.0:$PORT` (`--max-old-space-size=384`) with embedded PostgreSQL outbox worker (`WORKER_MODE=embedded`).
  - **FastAPI Python Service** bound internally to `127.0.0.1:8000` (`--workers 1`), authenticated via `INTERNAL_SERVICE_TOKEN` and never publicly exposed.
- **Database & Storage (Supabase Free):** Existing Supabase PostgreSQL (Session Pooler port `5432`, TLS verified via `/app/backend/certs/prod-ca-2021 (2).crt`) and 6 private Storage buckets (`product-images`, `organization-assets`, `staff-avatars`, `erp-documents`, `report-exports`, `ai-knowledge`).
- **Redis (Upstash Free):** TLS Redis (`rediss://...`).
- **Email (Brevo Free HTTPS API):** Outbound HTTPS API (`BREVO_API_KEY`), avoiding blocked free-tier SMTP ports.
- **Payments (Razorpay Test Mode):** Test keys + raw-body webhook signature verification.

## 2. Exact Render Dashboard Settings

- **Service Type:** Web Service
- **Service Name:** `enterprisex-backend`
- **GitHub Repository:** `https://github.com/MayankAgrawal2005/enterpriseX`
- **Branch:** `main`
- **Runtime:** `Docker`
- **Region:** `Singapore` (closest to India / Supabase Asia-South)
- **Instance Type:** `Free`
- **Root Directory:** `.` (repository root — required so `packages/shared`, `backend`, `python-service`, and `scripts` are in the Docker build context)
- **Dockerfile Path:** `./Dockerfile.render`
- **Docker Build Context:** `.`
- **Health Check Path:** `/health/live`
- **Auto-Deploy:** `Yes` (redeploy automatically on push to `main`)
- **Environment Variables:** Add all Render variables listed in `docs/deployment-env.md`.

## 3. Exact Vercel Dashboard Settings

- **Project Name:** `enterprisex`
- **GitHub Repository:** `https://github.com/MayankAgrawal2005/enterpriseX`
- **Production Branch:** `main`
- **Framework Preset:** `Next.js`
- **Root Directory:** `frontend`
- **Build & Development Settings (Override for npm workspaces):**
  - **Install Command:** `cd .. && npm ci --workspace=packages/shared --workspace=frontend --include-workspace-root`
  - **Build Command:** `cd .. && npm run build --workspace=packages/shared && npm run build --workspace=frontend`
  - **Output Directory:** `.next` (default)
- **Node.js Version:** `22.x`
- **Plan:** `Hobby` (academic non-commercial demonstration)
- **Environment Variables:** Add `BACKEND_API_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_RAZORPAY_KEY_ID` as documented in `docs/deployment-env.md`.

## 4. Database Migrations (Non-Destructive)

Before deploying new schema changes to Supabase:
1. Verify migrations against isolated local test PostgreSQL (`localhost:5433/enterprisex_test`).
2. Apply to Supabase only with:
   ```powershell
   npx --prefix backend prisma migrate deploy --schema backend/prisma/schema.prisma
   ```
3. **Never** run `prisma migrate reset`, `prisma db push --force-reset`, or destructive seed scripts against Supabase. Existing `EX-DEMO` and `Style Shirts (ORG-0002)` records are preserved.

## 5. Razorpay Test Webhook Configuration

After Render deploys and provides `https://<your-service>.onrender.com`:
- **Webhook URL:** `https://<your-service>.onrender.com/api/v1/webhooks/razorpay`
- **Secret:** Value of `RAZORPAY_WEBHOOK_SECRET`
- **Events to enable:**
  - `payment.captured`
  - `payment_link.paid`
  - `payment.failed`

## 6. Recommended Deployment Order

1. Verify local builds (`packages/shared`, `backend`, `frontend`, `python-service`, `Dockerfile.render`).
2. Push verified changes to `main`.
3. Provision/verify Upstash Free Redis (`rediss://...`).
4. Create Render Free Web Service using `Dockerfile.render` and add all Render environment variables (initially with `APP_URL` / `CORS_ORIGIN` set to placeholder or after step 6).
5. Verify `https://<render-url>/health/live` (`200 OK`) and `https://<render-url>/health/ready`.
6. Create Vercel Hobby project with Root Directory `frontend` and `BACKEND_API_URL=https://<render-url>/api/v1`.
7. Update `APP_URL` and `CORS_ORIGIN` on Render to the live `https://<vercel-url>` and redeploy Render if changed.
8. Register the Razorpay Test webhook URL in Razorpay Dashboard.
9. Run read-only smoke tests (Landing page, Login for all 7 roles, session persistence across refresh, Style Shirts data intact).

## 7. Free-Tier Limitations & Redeployment

- **Render Free Sleep:** Free web services spin down after 15 minutes of inactivity; the first request after sleep takes ~30–60s cold start, and the embedded outbox worker pauses while asleep and resumes on wake.
- **Upstash Free Redis:** Monitor command quota; `WORKER_CONCURRENCY=2` and bounded retries prevent excessive Redis polling.
- **Subsequent Fixes:** Push commits to `main`; both Render (`autoDeploy: true`) and Vercel automatically rebuild and deploy. Roll back via Render/Vercel deployment history if needed.

# Deployment, Environment & Backup Guide

## 1. Free-Tier Deployment Topology
- **Frontend (Vercel Hobby):** Root directory `frontend`, `BACKEND_API_URL` pointing to Render backend `/api/v1`.
- **Backend (Render Free Web Service):** `render.yaml` (`enterprisex-backend`), `WORKER_MODE=embedded`, `/health/live`.
- **Python Service (Render Free Web Service):** `render.yaml` (`enterprisex-python`), FastAPI Uvicorn, `/health/ready`.
- **Database & Storage (Supabase Free):** Pooled `DATABASE_URL` + direct `DIRECT_URL` + private Storage buckets.
- **Redis:** Existing Redis URL or Upstash TLS Redis.

## 2. Migration Strategy
- Never run `prisma migrate reset` against cloud Supabase.
- Use `npx prisma generate --schema=backend/prisma/schema.prisma` and `npx prisma migrate deploy --schema=backend/prisma/schema.prisma`.

## 3. Backup & Restore
- Backup: `.\scripts\backup.ps1 -DatabaseUrl "<URL>"`
- Restore verification (isolated test DB only): `.\scripts\restore.ps1 -TestDatabaseUrl "<TEST_URL>" -DumpFile "<FILE>"`
- Free-tier limitation: Managed point-in-time recovery (PITR) is not included on Supabase Free; scheduled `pg_dump` backups should be retained externally.

# EnterpriseX — Production Environment Variables Inventory

> **Security Rule:** Never commit actual `.env` files, database passwords, JWT secrets, service-role keys, API keys, or webhook secrets to GitHub. Configure these values directly in the Render and Vercel dashboards.

## 1. Render Free Web Service (`enterprisex-backend`)

| Variable Name | Required | Where to Obtain | Expected Format | Secret | Redeploy Required |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | Required | Set in `render.yaml` | `production` | No | Yes |
| `PORT` | Auto-set by Render | Provided automatically by Render | `10000` (Render default) | No | Auto |
| `APP_NAME` | Required | Application config | `EnterpriseX` | No | Yes |
| `APP_URL` | Required | Vercel production URL | `https://<your-app>.vercel.app` | No | Yes |
| `API_BASE_URL` | Required | Render public URL + `/api/v1` | `https://<your-service>.onrender.com/api/v1` | No | Yes |
| `CORS_ORIGIN` | Required | Vercel production URL (comma-separated if multiple) | `https://<your-app>.vercel.app` | No | Yes |
| `APP_TIMEZONE` | Optional | Default `Asia/Kolkata` | `Asia/Kolkata` | No | Yes |
| `APP_CURRENCY` | Optional | Default `INR` | `INR` | No | Yes |
| `DATABASE_URL` | Required | Supabase Dashboard → Connect → Session Pooler (port `5432`) with `?sslmode=verify-full&sslrootcert=/app/backend/certs/prod-ca-2021%20(2).crt&connection_limit=5` | `postgresql://postgres.<ref>:<url-encoded-pw>@aws-0-<region>.pooler.supabase.com:5432/postgres?...` | **Yes** | Yes |
| `DIRECT_URL` | Required (for migrations) | Supabase Dashboard → Direct / Session Pooler | `postgresql://...` | **Yes** | Yes |
| `DATABASE_SSL_CA_PATH` | Required | Set in `render.yaml` | `/app/backend/certs/prod-ca-2021 (2).crt` | No | Yes |
| `REDIS_URL` | Required | Upstash Console → Redis Database → TLS URL | `rediss://default:<token>@<host>.upstash.io:6379` | **Yes** | Yes |
| `QUEUE_PREFIX` | Optional | Default `enterprisex` | `enterprisex` | No | Yes |
| `WORKER_MODE` | Required | Set in `render.yaml` | `embedded` | No | Yes |
| `WORKER_CONCURRENCY` | Optional | Keep low on Free tier | `2` | No | Yes |
| `PYTHON_SERVICE_URL` | Required | Set in `render.yaml` | `http://127.0.0.1:8000` | No | Yes |
| `INTERNAL_SERVICE_TOKEN` | Required | Shared random 32+ char token (used by both Express and FastAPI in container) | `hex/base64 >= 32 chars` | **Yes** | Yes |
| `JWT_ACCESS_SECRET` | Required | Existing secure secret (>= 32 chars) | Random string >= 32 chars | **Yes** | Yes |
| `JWT_REFRESH_SECRET` | Required | Existing independent secure secret (>= 32 chars) | Random string >= 32 chars | **Yes** | Yes |
| `COOKIE_SECRET` | Required | Existing secure secret (>= 32 chars) | Random string >= 32 chars | **Yes** | Yes |
| `DATA_ENCRYPTION_KEY` | Required | Existing 32-byte hex/base64 encryption key | 64 hex chars (or 32-byte key) | **Yes** | Yes |
| `ACCESS_TOKEN_TTL` | Required | Preserve existing config | `45m` | No | Yes |
| `REFRESH_TOKEN_TTL` | Required | Preserve existing config | `7d` | No | Yes |
| `SUPABASE_URL` | Required | Supabase Dashboard → Project Settings → API | `https://<project-ref>.supabase.co` | No | Yes |
| `SUPABASE_SERVICE_ROLE_KEY` | Required | Supabase Dashboard → Project Settings → API (`service_role`) | `eyJ...` | **Yes** | Yes |
| `SUPABASE_PRODUCT_BUCKET` | Required | Supabase Storage | `product-images` | No | Yes |
| `SUPABASE_ORGANIZATION_BUCKET` | Required | Supabase Storage | `organization-assets` | No | Yes |
| `SUPABASE_AVATAR_BUCKET` | Required | Supabase Storage | `staff-avatars` | No | Yes |
| `SUPABASE_DOCUMENT_BUCKET` | Required | Supabase Storage | `erp-documents` | No | Yes |
| `SUPABASE_REPORT_BUCKET` | Required | Supabase Storage | `report-exports` | No | Yes |
| `SUPABASE_AI_BUCKET` | Required | Supabase Storage | `ai-knowledge` | No | Yes |
| `BREVO_API_KEY` | Required | Brevo Dashboard → SMTP & API → API Keys | `xkeysib-...` | **Yes** | Yes |
| `EMAIL_FROM` | Required | Verified sender in Brevo | `verified-sender@domain.com` | No | Yes |
| `EMAIL_FROM_NAME` | Optional | Display name | `EnterpriseX` | No | Yes |
| `EMAIL_PROVIDER` | Optional | Default `brevo` | `brevo` | No | Yes |
| `PAYMENT_MODE` | Required | Test mode only | `test` | No | Yes |
| `RAZORPAY_ENABLED` | Required | Enable Razorpay test mode | `true` | No | Yes |
| `RAZORPAY_KEY_ID` | Required | Razorpay Dashboard → Test Mode → API Keys | `rzp_test_...` | No | Yes |
| `RAZORPAY_KEY_SECRET` | Required | Razorpay Dashboard → Test Mode → API Keys | `...` | **Yes** | Yes |
| `RAZORPAY_WEBHOOK_SECRET` | Required | Razorpay Dashboard → Webhooks | `...` | **Yes** | Yes |
| `AI_ENABLED` | Required | Enable Groq AI | `true` | No | Yes |
| `AI_PROVIDER` | Required | OpenAI-compatible provider | `openai_compatible` | No | Yes |
| `AI_BASE_URL` | Required | Groq OpenAI-compatible base URL | `https://api.groq.com/openai/v1` | No | Yes |
| `AI_API_KEY` | Required | Groq Console → API Keys | `gsk_...` | **Yes** | Yes |
| `AI_MODEL` | Required | Configured Groq model | e.g. `llama-3.3-70b-versatile` | No | Yes |
| `EMBEDDING_PROVIDER` | Optional | Python service embedding mode | `mock` | No | Yes |
| `EMBEDDING_DIMENSIONS` | Optional | Python service vector dimensions | `384` | No | Yes |
| `ENABLE_DEMO_SEED` | Required | Disable automatic seeding in production | `false` | No | Yes |
| `ALLOW_DEMO_CREDENTIALS` | Optional | Keep `false` once public access is enabled | `false` | No | Yes |
| `LOG_LEVEL` | Optional | Structured logging level | `info` | No | Yes |

## 2. Vercel Hobby Frontend (`enterprisex-frontend`)

| Variable Name | Required | Where to Obtain | Expected Format | Secret | Redeploy Required |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `BACKEND_API_URL` | Required | Render public backend URL + `/api/v1` (server-side proxy only; never `NEXT_PUBLIC_`) | `https://<your-service>.onrender.com/api/v1` | No | Yes |
| `NEXT_PUBLIC_APP_NAME` | Optional | App display name | `EnterpriseX` | No | Yes |
| `NEXT_PUBLIC_APP_URL` | Required | Vercel production URL | `https://<your-app>.vercel.app` | No | Yes |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Optional (if Checkout UI enabled) | Razorpay Test Mode Key ID (`rzp_test_...`) | `rzp_test_...` | No | Yes |

> **Never** place `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY`, `AI_API_KEY`, or `RAZORPAY_KEY_SECRET` into any `NEXT_PUBLIC_*` variable.

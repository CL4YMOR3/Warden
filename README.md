# Inventory + HRMS (FastAPI + React PWA + Neon PostgreSQL)

Complete v1 monorepo for **Inventory Management + HRMS** with RBAC, Shifts, Attendance (Mobile Facial Recognition, Android/iOS WebAuthn Biometrics, and Biometric CSV Import), Wage/Payroll Engine, and Multi-Warehouse Inventory—engineered to run locally via Docker and deploy free on **Google Cloud Run (`asia-south1`) + Neon PostgreSQL**.

## Local Quickstart (Docker or Direct Neon)
```bash
cp .env.example .env
# Option A: Local Postgres via Docker
docker compose up --build -d
docker compose exec backend alembic upgrade head
docker compose exec backend python -m app.modules.rbac.seed

# Option B: Point .env DATABASE_URL directly at your Neon pooled URL
# db.py automatically normalizes postgresql:// -> postgresql+asyncpg:// and enables SSL
```

- **Frontend PWA:** http://localhost:5173
- **Swagger API Docs:** http://localhost:8000/docs
- **Default SuperAdmin:** `admin@company.local` / `ChangeMe123!`

## Mobile Biometric & Facial Recognition Architecture
- **Android / Mobile Fingerprint & Face Unlock (WebAuthn):** Uses the phone's hardware authenticator (`navigator.credentials`) with server-issued challenges—works directly in Chrome/Safari PWA with zero native APK build.
- **Lightweight On-Device Facial Recognition:** Captures a live frame from the mobile front camera, computes a compact **128-D face embedding** client-side (drop `@vladmandic/face-api` TinyFaceDetector + FaceRecognitionNet weights into `frontend/public/models/` for production inference; a deterministic canvas feature fallback is wired for immediate local testing), and verifies cosine/Euclidean distance in FastAPI with zero GPU or heavy ML packages on Cloud Run.

## Deploy to Google Cloud Run (Always Free)
1. Store `DATABASE_URL` (your Neon pooled URL) and `JWT_SECRET_KEY` in Google Secret Manager.
2. Run `GCP_PROJECT_ID=your-project-id bash deploy-cloudrun.sh`.

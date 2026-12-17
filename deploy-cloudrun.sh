#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${GCP_PROJECT_ID:?Set GCP_PROJECT_ID}"
REGION="${GCP_REGION:-asia-south1}"
SERVICE_NAME="${SERVICE_NAME:-warden}"
PUBLIC_ORIGIN="${PUBLIC_APP_URL:?Set PUBLIC_APP_URL (e.g. https://warden.yourdomain.com)}"
RP_ID="${WEBAUTHN_RP_ID:?Set WEBAUTHN_RP_ID (e.g. warden.yourdomain.com)}"

gcloud config set project "$PROJECT_ID"

gcloud run deploy "$SERVICE_NAME" \
  --source . \
  --region "$REGION" \
  --allow-unauthenticated \
  --min-instances 0 \
  --max-instances 3 \
  --memory 512Mi \
  --cpu 1 \
  --set-secrets "DATABASE_URL=WARDEN_DATABASE_URL:latest,JWT_SECRET_KEY=WARDEN_JWT_SECRET_KEY:latest,KYC_ENCRYPTION_KEY=WARDEN_KYC_ENCRYPTION_KEY:latest,SEED_ADMIN_PASSWORD=WARDEN_SEED_ADMIN_PASSWORD:latest" \
  --set-env-vars "APP_NAME=Warden,ENVIRONMENT=production,COOKIE_SECURE=true,DEFAULT_TIMEZONE=Asia/Kolkata,FACE_MATCH_THRESHOLD=0.50,PUBLIC_APP_URL=${PUBLIC_ORIGIN},CORS_ORIGINS=[\"${PUBLIC_ORIGIN}\"],WEBAUTHN_RP_ID=${RP_ID},WEBAUTHN_RP_NAME=Warden,WEBAUTHN_ORIGIN=${PUBLIC_ORIGIN}"

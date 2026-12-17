#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${FIREBASE_PROJECT_ID:?Set FIREBASE_PROJECT_ID}"
DATABASE_URL="${DATABASE_URL:?Set DATABASE_URL (Neon PostgreSQL URL)}"
REGION="${GCP_REGION:-asia-south1}"
SERVICE_NAME="${SERVICE_NAME:-warden}"
HOST_NAME="${CUSTOM_DOMAIN:-${PROJECT_ID}.web.app}"
PUBLIC_ORIGIN="https://${HOST_NAME}"

export GCP_PROJECT_ID="$PROJECT_ID"
export PUBLIC_APP_URL="$PUBLIC_ORIGIN"
export WEBAUTHN_RP_ID="$HOST_NAME"

gcloud config set project "$PROJECT_ID"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com

PROJECT_NUM="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${PROJECT_NUM}-compute@developer.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor" >/dev/null

bash scripts/init_prod_secrets.sh

(cd frontend && npm ci && npm run build)
firebase deploy --only hosting --project "$PROJECT_ID"

echo ""
echo "Warden is live at: ${PUBLIC_ORIGIN}"
echo "Create your Super Admin account at: ${PUBLIC_ORIGIN}/signup"

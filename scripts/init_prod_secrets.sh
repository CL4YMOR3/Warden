#!/usr/bin/env bash
set -euo pipefail

# One-command production bootstrap for Warden on Neon PostgreSQL + Google Cloud Run.
# Usage:
#   export GCP_PROJECT_ID="your-gcp-project"
#   export DATABASE_URL="postgresql://neondb_owner:...@ep-...neon.tech/neondb?sslmode=require&channel_binding=require"
#   export PUBLIC_APP_URL="https://warden.yourdomain.com"
#   export WEBAUTHN_RP_ID="warden.yourdomain.com"
#   export STORAGE_BUCKET="warden-media-prod"
#   bash scripts/init_prod_secrets.sh

: "${GCP_PROJECT_ID:?Set GCP_PROJECT_ID}"
: "${DATABASE_URL:?Set DATABASE_URL (Neon connection string)}"
: "${PUBLIC_APP_URL:?Set PUBLIC_APP_URL}"
: "${WEBAUTHN_RP_ID:?Set WEBAUTHN_RP_ID}"

JWT_SECRET_KEY="${JWT_SECRET_KEY:-$(python3 -c 'import secrets; print(secrets.token_hex(32))')}"
KYC_ENCRYPTION_KEY="${KYC_ENCRYPTION_KEY:-$(python3 -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())')}"
SEED_ADMIN_PASSWORD="${SEED_ADMIN_PASSWORD:-$(python3 -c 'import secrets; print(secrets.token_urlsafe(18))')}"

gcloud config set project "$GCP_PROJECT_ID"

upsert_secret() {
  local name="$1"
  local value="$2"
  if gcloud secrets describe "$name" >/dev/null 2>&1; then
    printf "%s" "$value" | gcloud secrets versions add "$name" --data-file=- >/dev/null
  else
    printf "%s" "$value" | gcloud secrets create "$name" --data-file=- --replication-policy="automatic" >/dev/null
  fi
  echo "Stored secret: $name"
}

upsert_secret "WARDEN_DATABASE_URL" "$DATABASE_URL"
upsert_secret "WARDEN_JWT_SECRET_KEY" "$JWT_SECRET_KEY"
upsert_secret "WARDEN_KYC_ENCRYPTION_KEY" "$KYC_ENCRYPTION_KEY"
upsert_secret "WARDEN_SEED_ADMIN_PASSWORD" "$SEED_ADMIN_PASSWORD"

echo "Running Neon PostgreSQL migrations (alembic upgrade head)..."
(cd backend && DATABASE_URL="$DATABASE_URL" alembic upgrade head)

echo "Seeding Warden permissions and system roles..."
(cd backend && DATABASE_URL="$DATABASE_URL" SEED_ADMIN_PASSWORD="$SEED_ADMIN_PASSWORD" python3 -m app.modules.rbac.seed)

echo "Deploying Warden to Google Cloud Run..."
bash deploy-cloudrun.sh

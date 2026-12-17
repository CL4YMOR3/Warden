param(
    [Parameter(Mandatory = $true)]
    [string]$ProjectId,

    [Parameter(Mandatory = $true)]
    [string]$DatabaseUrl,

    [string]$Region = "asia-south1",
    [string]$ServiceName = "warden",
    [string]$CustomDomain = ""
)

$ErrorActionPreference = "Stop"

$HostName = if ($CustomDomain) { $CustomDomain } else { "$ProjectId.web.app" }
$PublicOrigin = "https://$HostName"

Write-Host "==> 1/7 Configuring Google Cloud & Firebase project: $ProjectId"
gcloud config set project $ProjectId

Write-Host "==> 2/7 Enabling Cloud Run, Cloud Build, Artifact Registry, and Secret Manager APIs"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com

$ProjectNum = (gcloud projects describe $ProjectId --format="value(projectNumber)").Trim()
gcloud projects add-iam-policy-binding $ProjectId `
    --member="serviceAccount:${ProjectNum}-compute@developer.gserviceaccount.com" `
    --role="roles/secretmanager.secretAccessor" | Out-Null

Write-Host "==> 3/7 Generating and storing production secrets in Secret Manager"
$JwtSecret = (python -c "import secrets; print(secrets.token_hex(32))").Trim()
$KycKey = (python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())").Trim()
$SeedPwd = (python -c "import secrets; print(secrets.token_urlsafe(18))").Trim()

function Upsert-Secret([string]$Name, [string]$Value) {
    $ErrorActionPreference = "Continue"
    gcloud secrets describe $Name *> $null
    $exists = ($LASTEXITCODE -eq 0)
    $ErrorActionPreference = "Stop"
    if ($exists) {
        $Value | gcloud secrets versions add $Name --data-file=- | Out-Null
    } else {
        $Value | gcloud secrets create $Name --data-file=- --replication-policy="automatic" | Out-Null
    }
    Write-Host "    Stored secret: $Name"
}

Upsert-Secret "WARDEN_DATABASE_URL" $DatabaseUrl
Upsert-Secret "WARDEN_JWT_SECRET_KEY" $JwtSecret
Upsert-Secret "WARDEN_KYC_ENCRYPTION_KEY" $KycKey
Upsert-Secret "WARDEN_SEED_ADMIN_PASSWORD" $SeedPwd

Write-Host "==> 4/7 Running Neon PostgreSQL migrations and RBAC seed"
$env:DATABASE_URL = $DatabaseUrl
$env:SEED_ADMIN_PASSWORD = $SeedPwd
Push-Location backend
try {
    alembic upgrade head
    python -m app.modules.rbac.seed
} finally {
    Pop-Location
}

Write-Host "==> 5/7 Deploying FastAPI backend to Cloud Run ($Region)"
$EnvVars = "APP_NAME=Warden,ENVIRONMENT=production,COOKIE_SECURE=true,DEFAULT_TIMEZONE=Asia/Kolkata,FACE_MATCH_THRESHOLD=0.50,PUBLIC_APP_URL=$PublicOrigin,CORS_ORIGINS=[`"$PublicOrigin`"],WEBAUTHN_RP_ID=$HostName,WEBAUTHN_RP_NAME=Warden,WEBAUTHN_ORIGIN=$PublicOrigin"
gcloud run deploy $ServiceName `
    --source . `
    --region $Region `
    --allow-unauthenticated `
    --min-instances 0 `
    --max-instances 3 `
    --memory 512Mi `
    --cpu 1 `
    --set-secrets "DATABASE_URL=WARDEN_DATABASE_URL:latest,JWT_SECRET_KEY=WARDEN_JWT_SECRET_KEY:latest,KYC_ENCRYPTION_KEY=WARDEN_KYC_ENCRYPTION_KEY:latest,SEED_ADMIN_PASSWORD=WARDEN_SEED_ADMIN_PASSWORD:latest" `
    --set-env-vars $EnvVars

Write-Host "==> 6/7 Building React frontend for Firebase Hosting"
Push-Location frontend
try {
    npm ci
    npm run build
} finally {
    Pop-Location
}

Write-Host "==> 7/7 Deploying frontend and API proxy rules to Firebase Hosting"
firebase deploy --only hosting --project $ProjectId

Write-Host ""
Write-Host "Warden is live at: $PublicOrigin"
Write-Host "Create your Super Admin account at: $PublicOrigin/signup"

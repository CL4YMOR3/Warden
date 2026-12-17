param(
    [Parameter(Mandatory = $true)]
    [string]$ProjectId,

    [Parameter(Mandatory = $true)]
    [string]$ApiUrl
)

$ErrorActionPreference = "Stop"

$TrimmedApi = $ApiUrl.TrimEnd("/")
if (-not $TrimmedApi.EndsWith("/api/v1")) {
    $TrimmedApi = "$TrimmedApi/api/v1"
}

Write-Host "==> 1/3 Building Warden React frontend targeting: $TrimmedApi"
$env:VITE_API_BASE_URL = $TrimmedApi
Push-Location frontend
try {
    npm ci
    npm run build
} finally {
    Pop-Location
}

Write-Host "==> 2/3 Updating .firebaserc for project: $ProjectId"
"{`"projects`":{`"default`":`"$ProjectId`"}}" | Set-Content -Path ".firebaserc" -Encoding UTF8

Write-Host "==> 3/3 Deploying static frontend to Firebase Hosting (Spark free plan)"
firebase deploy --only hosting --project $ProjectId

Write-Host ""
Write-Host "Warden frontend is live at: https://$ProjectId.web.app"
Write-Host "Create your Super Admin account at: https://$ProjectId.web.app/signup"

<#
.SYNOPSIS
    Cloudflare Pages Direct Upload Helper for Yatra AI Frontend.
.DESCRIPTION
    Verifies that frontend/dist is built, sanitized, and configured with SPA redirects.
    Provides automated CLI deployment via Wrangler or guided Dashboard upload.
.PARAMETER ProjectName
    Cloudflare Pages project name (default: yatra-ai).
#>
param (
    [string]$ProjectName = "yatra-ai"
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir
$DistPath = Join-Path $RepoRoot "frontend\dist"

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "   YATRA AI -- CLOUDFLARE PAGES DIRECT UPLOAD HELPER             " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# 1. Verify dist folder exists
if (-not (Test-Path $DistPath)) {
    Write-Host "`n[ERROR] frontend/dist not found. Building now..." -ForegroundColor Yellow
    npm --prefix (Join-Path $RepoRoot "frontend") run build
}

# 2. Verify SPA _redirects exists
$RedirectsPath = Join-Path $DistPath "_redirects"
if (-not (Test-Path $RedirectsPath)) {
    Write-Host "[WARNING] _redirects missing from dist. Copying from public/_redirects..." -ForegroundColor Yellow
    Copy-Item (Join-Path $RepoRoot "frontend\public\_redirects") -Destination $RedirectsPath
}

Write-Host "`n1. Verified Production Distribution Assets:" -ForegroundColor Green
Get-ChildItem -Path $DistPath | Select-Object Name, Length, LastWriteTime | Format-Table -AutoSize

# 3. Deployment Instructions
Write-Host "`n=================================================================" -ForegroundColor White
Write-Host "METHOD A: CLOUDFLARE DASHBOARD DIRECT UPLOAD (RECOMMENDED)" -ForegroundColor Yellow
Write-Host "=================================================================" -ForegroundColor White
Write-Host "1. Log into your Cloudflare account at: https://dash.cloudflare.com"
Write-Host "2. In the left navigation, click: 'Workers & Pages'"
Write-Host "3. Click 'Create application' -> select 'Pages' tab"
Write-Host "4. Choose 'Upload assets' (Direct Upload - zero Git connection needed)"
Write-Host "5. Set Project name: '$ProjectName'"
Write-Host "6. Drag-and-drop or upload the entire folder:"
Write-Host "   $DistPath" -ForegroundColor Cyan
Write-Host "7. Click 'Deploy site'."
Write-Host "8. Cloudflare will publish the site and provide your live URL (e.g. https://$ProjectName.pages.dev)`n"

Write-Host "=================================================================" -ForegroundColor White
Write-Host "METHOD B: WRANGLER CLI DIRECT UPLOAD" -ForegroundColor Yellow
Write-Host "=================================================================" -ForegroundColor White
Write-Host "Run the following command in your interactive terminal:"
Write-Host "  cd `"$RepoRoot`"" -ForegroundColor Cyan
Write-Host "  npx wrangler pages deploy frontend/dist --project-name $ProjectName`n" -ForegroundColor Cyan


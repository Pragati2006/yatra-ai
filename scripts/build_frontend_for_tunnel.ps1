<#
.SYNOPSIS
    Builds the React 19 / Vite frontend with an explicit Cloudflare Quick Tunnel API URL.
.DESCRIPTION
    Because Vite embeds environment variables at build time, any temporary Quick Tunnel URL
    must be injected during the build step before deploying frontend/dist to Cloudflare Pages.
.PARAMETER TunnelUrl
    The active Cloudflare Quick Tunnel URL (e.g., https://random-subdomain.trycloudflare.com).
#>
param (
    [Parameter(Mandatory = $true, HelpMessage = "Active Cloudflare Quick Tunnel URL")]
    [string]$TunnelUrl
)

$ErrorActionPreference = "Stop"

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "   YATRA AI -- FRONTEND PRODUCTION BUILD FOR QUICK TUNNEL        " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# 1. Normalize Tunnel URL
$CleanUrl = $TunnelUrl.Trim().TrimEnd("/")
if (-not ($CleanUrl.StartsWith("https://") -or $CleanUrl.StartsWith("http://"))) {
    Write-Host "[ERROR] Tunnel URL must start with 'https://' or 'http://'. Given: $TunnelUrl" -ForegroundColor Red
    exit 1
}

Write-Host "Target Backend API URL: $CleanUrl" -ForegroundColor Green

# 2. Resolve Paths
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = (Resolve-Path "$ScriptDir\..").Path
$FrontendDir = Join-Path $ProjectRoot "frontend"

if (-not (Test-Path $FrontendDir)) {
    Write-Host "[ERROR] Frontend directory not found at $FrontendDir" -ForegroundColor Red
    exit 1
}

Set-Location $FrontendDir

# 3. Set Build Environment Variable
$env:VITE_API_URL = $CleanUrl

Write-Host "Building production Vite bundle with VITE_API_URL=$CleanUrl..." -ForegroundColor Cyan

# 4. Execute Build
npm.cmd run build

if ($LASTEXITCODE -ne 0) {
    Write-Host "`n[ERROR] Frontend build failed with exit code $LASTEXITCODE." -ForegroundColor Red
    exit $LASTEXITCODE
}

# 5. Verify Output
$DistDir = Join-Path $FrontendDir "dist"
$RedirectsFile = Join-Path $DistDir "_redirects"

if (-not (Test-Path $DistDir)) {
    Write-Host "[ERROR] dist directory was not created!" -ForegroundColor Red
    exit 1
}

if (-not (Test-Path $RedirectsFile)) {
    Write-Host "[WARNING] dist/_redirects was not found. Copying from public/_redirects..." -ForegroundColor Yellow
    Copy-Item "$FrontendDir\public\_redirects" $RedirectsFile -Force
}

Write-Host "`n=================================================================" -ForegroundColor Green
Write-Host "  BUILD SUCCESSFUL: frontend/dist is ready for Cloudflare Pages! " -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Green
Write-Host "Next Steps for Academic Demonstration:" -ForegroundColor White
Write-Host "  1. Keep your local backend running on http://127.0.0.1:8000." -ForegroundColor Gray
Write-Host "  2. Keep your Quick Tunnel running with URL: $CleanUrl." -ForegroundColor Gray
Write-Host "  3. Deploy the compiled 'frontend/dist' folder to Cloudflare Pages" -ForegroundColor Gray
Write-Host "     (via Cloudflare Dashboard Direct Upload or 'npx wrangler pages deploy dist')." -ForegroundColor Gray
Write-Host "  4. Note: If the Quick Tunnel is restarted, a new URL will be generated," -ForegroundColor Yellow
Write-Host "     requiring re-running this build script with the new URL.`n" -ForegroundColor Yellow


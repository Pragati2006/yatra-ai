<#
.SYNOPSIS
    Cloudflare Quick Tunnel Launcher for Yatra AI Local Backend.
.DESCRIPTION
    Safely bridges http://127.0.0.1:8000 to a temporary public HTTPS URL
    via Cloudflare's free TryCloudflare Quick Tunnel.
    Requires manual invocation and prior health-check confirmation.
.PARAMETER BackendUrl
    Local backend endpoint to bridge (default: http://127.0.0.1:8000).
#>
param (
    [string]$BackendUrl = "http://127.0.0.1:8000"
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = (Resolve-Path "$ScriptDir\..").Path

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "   YATRA AI -- CLOUDFLARE QUICK TUNNEL LAUNCHER                 " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# 1. Verify Local Backend is Actively Running
Write-Host "`n1. Verifying Local Backend Health..." -ForegroundColor White
$HealthEndpoint = "$BackendUrl/api/health"
try {
    $response = Invoke-RestMethod -Uri $HealthEndpoint -Method Get -TimeoutSec 3 -ErrorAction Stop
    Write-Host "   Backend status: [HEALTHY & RUNNING]" -ForegroundColor Green
    Write-Host "   Health response: $($response | ConvertTo-Json -Compress)" -ForegroundColor Gray
} catch {
    Write-Host "`n[ERROR] Could not connect to local backend at $HealthEndpoint." -ForegroundColor Red
    Write-Host "Please start the local backend first using:" -ForegroundColor Yellow
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\scripts\start_backend_production.ps1`n" -ForegroundColor White
    exit 1
}

# 2. Check for cloudflared executable
Write-Host "`n2. Checking for 'cloudflared' binary..." -ForegroundColor White
$CloudflaredCmd = Get-Command "cloudflared" -ErrorAction SilentlyContinue
$LocalCloudflared = Join-Path $ProjectRoot "tools\cloudflared.exe"

$CloudflaredExe = if ($CloudflaredCmd) { $CloudflaredCmd.Source } elseif (Test-Path $LocalCloudflared) { $LocalCloudflared } else { $null }

if (-not $CloudflaredExe) {
    Write-Host "[WARNING] 'cloudflared' command was not found in your PATH or in tools\." -ForegroundColor Yellow
    Write-Host "To install Cloudflare Tunnel CLI on Windows:" -ForegroundColor White
    Write-Host "  Option A: winget install --id Cloudflare.cloudflared" -ForegroundColor Cyan
    Write-Host "  Option B: Download directly from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/`n" -ForegroundColor Cyan
    exit 1
}
Write-Host "   Found: $CloudflaredExe" -ForegroundColor Green

# 3. Security Warning & Manual Confirmation Gate
Write-Host "`n=================================================================" -ForegroundColor Yellow
Write-Host "                     SECURITY NOTICE                             " -ForegroundColor Yellow
Write-Host "=================================================================" -ForegroundColor Yellow
Write-Host " - This script starts a temporary public Cloudflare Quick Tunnel." -ForegroundColor White
Write-Host " - Anyone with the generated *.trycloudflare.com URL can access" -ForegroundColor White
Write-Host "   your local backend's public API routes." -ForegroundColor White
Write-Host " - The URL is ephemeral and will change each time the tunnel starts." -ForegroundColor White
Write-Host " - Your local SQLite database and backend process remain on this PC." -ForegroundColor White
Write-Host " - DO NOT leave this tunnel running unattended." -ForegroundColor Yellow
Write-Host " - Press Ctrl+C in this terminal to terminate the tunnel immediately." -ForegroundColor White
Write-Host "=================================================================`n" -ForegroundColor Yellow

$Confirm = Read-Host "Do you want to proceed and launch the Quick Tunnel? (y/N)"
if ($Confirm -ne "y" -and $Confirm -ne "Y") {
    Write-Host "Tunnel launch cancelled by user." -ForegroundColor Gray
    exit 0
}

# 4. Start Cloudflare Tunnel
Write-Host "`nStarting Quick Tunnel for $BackendUrl..." -ForegroundColor Cyan
Write-Host "Look for the '*.trycloudflare.com' URL in the logs below.`n" -ForegroundColor White

try {
    & $CloudflaredExe tunnel --url $BackendUrl --metrics 127.0.0.1:20241 --no-autoupdate
} catch {
    Write-Host "`nTunnel terminated cleanly." -ForegroundColor Yellow
}


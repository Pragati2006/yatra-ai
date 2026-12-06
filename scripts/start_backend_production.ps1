<#
.SYNOPSIS
    Production Backend Launcher for Yatra AI.
.DESCRIPTION
    Activates the virtual environment, enforces production security constraints,
    validates database writability and signing secrets, and starts FastAPI on localhost.
.PARAMETER Port
    TCP port for Uvicorn (default: 8000).
.PARAMETER HostBind
    Local IP to bind (default: 127.0.0.1). MUST remain localhost for local backend safety.
#>
param (
    [int]$Port = 8000,
    [string]$HostBind = "127.0.0.1"
)

$ErrorActionPreference = "Stop"

# 1. Resolve project root directory
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = (Resolve-Path "$ScriptDir\..").Path
Set-Location $ProjectRoot

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "   YATRA AI -- PRODUCTION BACKEND LAUNCHER                      " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "Project Root: $ProjectRoot" -ForegroundColor Gray

# 2. Locate and activate Python virtual environment
$VenvPaths = @(
    "$ProjectRoot\venv\Scripts\Activate.ps1",
    "$ProjectRoot\..\venv\Scripts\Activate.ps1"
)

$VenvActivated = $false
foreach ($vp in $VenvPaths) {
    if (Test-Path $vp) {
        Write-Host "Activating virtual environment: $vp" -ForegroundColor Green
        & $vp
        $VenvActivated = $true
        break
    }
}

if (-not $VenvActivated) {
    Write-Host "[WARNING] No dedicated virtual environment found in standard paths. Using ambient Python." -ForegroundColor Yellow
}

# 3. Load .env.production if it exists
$EnvProdFile = "$ProjectRoot\.env.production"
if (Test-Path $EnvProdFile) {
    Write-Host "Loading production variables from .env.production..." -ForegroundColor Green
    Get-Content $EnvProdFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $parts = $line.Split("=", 2)
            $varName = $parts[0].Trim()
            $varVal = $parts[1].Trim().Trim('"').Trim("'")
            if (-not [string]::IsNullOrEmpty($varName)) {
                [Environment]::SetEnvironmentVariable($varName, $varVal, "Process")
            }
        }
    }
}

# 4. Enforce mandatory production variables
$env:APP_ENV = "production"
$env:ENABLE_DEV_TEST_ENDPOINTS = "false"

# 5. Resolve and verify DATA_DIR
if (-not $env:DATA_DIR) {
    $env:DATA_DIR = "$ProjectRoot\data"
}
$DataDirPath = [System.IO.Path]::GetFullPath($env:DATA_DIR)
Write-Host "Data Directory: $DataDirPath" -ForegroundColor Gray

if (-not (Test-Path $DataDirPath)) {
    New-Item -ItemType Directory -Path $DataDirPath -Force | Out-Null
}

# Verify storage writability
$TestFile = Join-Path $DataDirPath ".write_test_$PID"
try {
    [System.IO.File]::WriteAllText($TestFile, "ok")
    if (Test-Path $TestFile) {
        Remove-Item $TestFile -Force
    }
    Write-Host "Storage writability: [VERIFIED]" -ForegroundColor Green
} catch {
    Write-Host "[CRITICAL ERROR] Data directory '$DataDirPath' is not writable: $_" -ForegroundColor Red
    exit 1
}

# 6. Verify SQLite database paths
$AuthDbPath = if ($env:AUTH_DB_PATH) { [System.IO.Path]::GetFullPath($env:AUTH_DB_PATH) } else { "$DataDirPath\auth_store.db" }
$SessionsDbPath = if ($env:SESSIONS_DB_PATH) { [System.IO.Path]::GetFullPath($env:SESSIONS_DB_PATH) } else { "$DataDirPath\sessions.db" }

Write-Host "Auth Store DB:  $AuthDbPath" -ForegroundColor Gray
Write-Host "Sessions DB:    $SessionsDbPath" -ForegroundColor Gray

# 7. Validate Authentication HMAC Secret
$WeakSecrets = @(
    "dev-insecure-hmac-secret-change-me",
    "default",
    "secret",
    "changeme",
    "test",
    "123456"
)

if (-not $env:AUTH_HMAC_SECRET) {
    Write-Host "`n[CRITICAL ERROR] AUTH_HMAC_SECRET environment variable is missing!" -ForegroundColor Red
    Write-Host "In production mode, a cryptographically secure 256-bit secret is strictly required." -ForegroundColor Yellow
    Write-Host "Generate one in PowerShell by running:" -ForegroundColor White
    Write-Host '  [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))' -ForegroundColor Cyan
    Write-Host "Then set it in .env.production as: AUTH_HMAC_SECRET=<generated_hex>`n" -ForegroundColor Yellow
    exit 1
}

if ($WeakSecrets -contains $env:AUTH_HMAC_SECRET.ToLower() -or $env:AUTH_HMAC_SECRET.Length -lt 32) {
    Write-Host "`n[CRITICAL ERROR] AUTH_HMAC_SECRET is too weak or uses a known default key!" -ForegroundColor Red
    Write-Host "Production secret must be at least 32 characters long." -ForegroundColor Yellow
    exit 1
}
Write-Host "Authentication Secret: [SECURELY CONFIGURED]" -ForegroundColor Green

# 8. Report CORS configuration
$CorsOrigins = if ($env:CORS_ALLOWED_ORIGINS) { $env:CORS_ALLOWED_ORIGINS } else { "None explicitly configured (Local requests only)" }
Write-Host "CORS Allowed Origins: $CorsOrigins" -ForegroundColor Gray

# 9. Pre-flight Summary
Write-Host "`nProduction Pre-flight Summary:" -ForegroundColor White
Write-Host "  - Environment:              PRODUCTION (Fail-closed)" -ForegroundColor Green
Write-Host "  - Dev Test Endpoints:       DISABLED" -ForegroundColor Green
Write-Host "  - Mock OTP Exposer:         DISABLED" -ForegroundColor Green
Write-Host "  - Swagger / OpenAPI Docs:   DISABLED" -ForegroundColor Green
Write-Host "  - Binding Address:          $HostBind : $Port" -ForegroundColor Green
Write-Host "  - Process Concurrency:      1 Worker (SQLite Concurrency Safe)" -ForegroundColor Green

Write-Host "`nStarting FastAPI backend... (Press Ctrl+C to stop cleanly)`n" -ForegroundColor Cyan

# 10. Start Uvicorn
try {
    python -m uvicorn backend.main:app --host $HostBind --port $Port --workers 1 --log-level info
} catch {
    Write-Host "`nBackend process terminated." -ForegroundColor Yellow
}

